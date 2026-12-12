"""TraceLab GDB tracer (v1).

Runs *inside* gdb:   gdb -batch -x trace.py ./prog
Config is read from the JSON file named by $TRACELAB_CONFIG.

Output: NDJSON written to config["out_path"], one object per line:
    {"kind": "header", ...}
    {"kind": "step", ...}        (one per paused line, written as we go)
    {"kind": "footer", ...}      (missing if the tracer was killed)
Writing line-by-line means a hard kill (timeout) still leaves a usable,
truncated trace behind.

The tracer emits RAW snapshots only (line, frames, locals, structure values,
reads). Event diffing and schema shaping happen in backend/app/postprocess.py
so this file stays small and the contract lives in one place.
"""
import ast
import itertools
import json
import os
import re
import time

import gdb  # type: ignore

CFG = json.load(open(os.environ["TRACELAB_CONFIG"], encoding="utf-8"))
SOURCE_BASENAME = "main.cpp"
SOURCE_LINES = open(CFG["source_path"], encoding="utf-8", errors="replace").read().split("\n")

MAX_STEPS = int(CFG.get("max_steps", 5000))
WALL_DEADLINE = time.monotonic() + int(CFG.get("wall_ms", 30000)) / 1000.0
STRUCT_CAP_1D = 256
STRUCT_CAP_2D = 64
LOCAL_CAP = 64
LOCAL_DEPTH = 3
STDOUT_CAP = 64 * 1024

OUT = open(CFG["out_path"], "w", encoding="utf-8")


def emit(obj):
    OUT.write(json.dumps(obj, default=str, separators=(",", ":")) + "\n")
    OUT.flush()


# --------------------------------------------------------------------------
# value conversion
# --------------------------------------------------------------------------
class Clip:
    """Mutable flag so nested conversion can report truncation."""

    def __init__(self):
        self.truncated = False


def _is_char(t):
    return t.sizeof == 1 and t.code in (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_CHAR) and (
        "char" in str(t)
    )


def _char(n):
    n &= 0xFF
    if n == 0:
        return "\\0"
    if 32 <= n < 127:
        return chr(n)
    return "\\x%02x" % n


_LAZY_STRING = getattr(gdb, "LazyString", None)  # not exposed by every gdb build (e.g. Debian's)


def _lazy_to_str(s):
    # std::string printers return a lazy string; detect it by behaviour, not class name
    if (_LAZY_STRING is not None and isinstance(s, _LAZY_STRING)) or (
        not isinstance(s, (gdb.Value, str)) and callable(getattr(s, "value", None))
    ):
        s = s.value()
    if isinstance(s, gdb.Value):
        try:
            return s.string(errors="replace")
        except gdb.error:
            return str(s)
    return s if isinstance(s, str) else str(s)


def to_py(val, depth=0, cap=LOCAL_CAP, clip=None, max_depth=LOCAL_DEPTH):
    clip = clip or Clip()
    try:
        t = val.type.strip_typedefs()
        if t.code in (gdb.TYPE_CODE_REF, gdb.TYPE_CODE_RVALUE_REF):
            val = val.referenced_value()
            t = val.type.strip_typedefs()
        vis = gdb.default_visualizer(val)
        if vis is not None:
            return _vis_to_py(vis, depth, cap, clip, max_depth)
        code = t.code
        if code == gdb.TYPE_CODE_BOOL:
            return bool(val)
        if _is_char(t):
            return _char(int(val))
        if code in (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_CHAR, gdb.TYPE_CODE_ENUM):
            return int(val)
        if code == gdb.TYPE_CODE_FLT:
            f = float(val)
            return f if f == f and f not in (float("inf"), float("-inf")) else str(f)
        if code == gdb.TYPE_CODE_ARRAY:
            lo, hi = t.range()
            n = hi - lo + 1
            if n > cap:
                clip.truncated = True
            if depth >= max_depth:
                return "[…%d]" % n
            return [to_py(val[i], depth + 1, cap, clip, max_depth) for i in range(lo, lo + min(n, cap))]
        if code == gdb.TYPE_CODE_PTR:
            addr = int(val)
            return None if addr == 0 else "0x%x" % addr
        if code in (gdb.TYPE_CODE_STRUCT, gdb.TYPE_CODE_UNION):
            if depth >= max_depth:
                return "{…}"
            out = {}
            for fld in t.fields():
                if fld.is_base_class or not fld.name or fld.artificial:
                    continue
                if hasattr(fld, "bitpos") or fld.type is not None:
                    try:
                        out[fld.name] = to_py(val[fld.name], depth + 1, cap, clip, max_depth)
                    except gdb.error:
                        pass
            return out
        return str(val)
    except (gdb.error, gdb.MemoryError, RuntimeError, ValueError, OverflowError):
        return "<unreadable>"


def _vis_to_py(vis, depth, cap, clip, max_depth):
    hint = vis.display_hint() if hasattr(vis, "display_hint") else None
    if hint == "string":
        return _lazy_to_str(vis.to_string())
    if not hasattr(vis, "children"):
        s = vis.to_string()
        return _lazy_to_str(s) if s is not None else None
    if depth >= max_depth:
        return "[…]"
    kids = vis.children()
    if hint == "map":
        taken = list(itertools.islice(kids, 2 * cap + 2))
        if len(taken) > 2 * cap:
            clip.truncated = True
            taken = taken[: 2 * cap]
        out = []
        for i in range(0, len(taken) - 1, 2):
            out.append([_child(taken[i][1], depth, cap, clip, max_depth),
                        _child(taken[i + 1][1], depth, cap, clip, max_depth)])
        return out
    taken = list(itertools.islice(kids, cap + 1))
    if len(taken) > cap:
        clip.truncated = True
        taken = taken[:cap]
    return [_child(v, depth, cap, clip, max_depth) for _, v in taken]


def _child(v, depth, cap, clip, max_depth):
    if isinstance(v, gdb.Value):
        return to_py(v, depth + 1, cap, clip, max_depth)
    return v if isinstance(v, (int, float, str, bool)) or v is None else str(v)


_LEN_RE = re.compile(r"(?:length|with) (\d+)")


def container_len(val):
    """Real outer length of a container/array, even when clipped."""
    try:
        t = val.type.strip_typedefs()
        if t.code in (gdb.TYPE_CODE_REF, gdb.TYPE_CODE_RVALUE_REF):
            val = val.referenced_value()
            t = val.type.strip_typedefs()
        if t.code == gdb.TYPE_CODE_ARRAY:
            lo, hi = t.range()
            return hi - lo + 1
        vis = gdb.default_visualizer(val)
        if vis is not None:
            s = vis.to_string()
            if s is not None and not isinstance(s, gdb.Value):
                m = _LEN_RE.search(str(s))
                if m:
                    return int(m.group(1))
    except (gdb.error, gdb.MemoryError, RuntimeError):
        pass
    return None


# --------------------------------------------------------------------------
# frames
# --------------------------------------------------------------------------
def is_user_frame(f):
    try:
        sal = f.find_sal()
        return sal.symtab is not None and os.path.basename(sal.symtab.filename) == SOURCE_BASENAME
    except (gdb.error, RuntimeError):
        return False


def user_frames():
    """User frames, innermost first."""
    out = []
    f = gdb.newest_frame()
    while f is not None:
        if is_user_frame(f):
            out.append(f)
        try:
            f = f.older()
        except gdb.error:
            break
    return out


def fn_name(f):
    n = f.name() or "??"
    return n.split("(")[0]


VISITED = {}  # frame_id -> set(lines stopped at least once)
COMPLETED = {}  # frame_id -> set(lines execution has moved past at least once)
LAST_LINE = {}  # frame_id -> line of the previous stop in that frame
RUN_CONTINUES = {}  # frame_id -> this stop is a further fragment of the same line
EXITING = set()  # frame_ids that already stopped on their function's closing `}`
_FOR_HEADER = re.compile(r"\bfor\s*\(")
_RETURN = re.compile(r"\breturn\b")
_SCALAR_CODES = (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_FLT, gdb.TYPE_CODE_BOOL, gdb.TYPE_CODE_CHAR,
                 gdb.TYPE_CODE_ENUM, gdb.TYPE_CODE_PTR)


def declared(sym, frame_id, line):
    """Has the declaration of local `sym` run by the time we are at `line`?

    A line can have several stops (DWARF fragments). In general a variable
    declared on the current line is only valid once execution has left that
    line at least once — before that its memory is garbage (and for a vector
    or map the pretty printer would read nonsense). The exception is a scalar
    in a `for (...)` header: the init fragment runs first, so from the second
    stop on that line the loop variable is real (`for (int i = 0; ...)`).
    """
    if sym.line < line:
        return True
    if sym.line > line:
        return False
    try:
        scalar = sym.type.strip_typedefs().code in _SCALAR_CODES
    except (gdb.error, RuntimeError):
        scalar = False
    loop_var = scalar and _FOR_HEADER.search(clean_line(line)) is not None
    marks = VISITED if loop_var else COMPLETED
    return line in marks.get(frame_id, ())


_END_LINE = {}


def block_end_line(blk):
    key = (blk.start, blk.end)
    if key not in _END_LINE:
        _END_LINE[key] = gdb.find_pc_line(blk.end - 1).line
    return _END_LINE[key]


def destroyed(sym, blk, frame_id, line):
    """Is a class object already destructed at this stop?

    Destructors run on scope exit: inside the `}` line that closes the
    object's block, or — g++ attributes it this way — inside a `return` line,
    which exits every block of the function. The first stop on such a line
    (or the first one after a callee returned) is before them; any further stop
    in the same unbroken run may be after them, with the memory already freed.
    Hiding the object one fragment early is preferred to showing freed memory.
    """
    try:
        if sym.type.strip_typedefs().code in _SCALAR_CODES:
            return False
        if frame_id in EXITING:
            return True  # already stopped on the function's closing brace
        if not RUN_CONTINUES.get(frame_id):
            return False
        if _RETURN.search(clean_line(line)):
            return True
        return block_end_line(blk) == line
    except (gdb.error, RuntimeError):
        return False


def owning_block(f, name):
    try:
        blk = f.block()
    except RuntimeError:
        return None
    while blk is not None and not blk.is_global and not blk.is_static:
        for sym in blk:
            if sym.name == name:
                return blk
        if blk.function is not None:
            return None
        blk = blk.superblock
    return None


def frame_vars(f, frame_id, line, cap=LOCAL_CAP):
    """(args, locals) visible at `line`; skips locals whose declaration has not run yet."""
    args, locs = {}, {}
    try:
        blk = f.block()
    except RuntimeError:
        return args, locs
    while blk is not None and not blk.is_global and not blk.is_static:
        for sym in blk:
            name = sym.name
            if name in args or name in locs or name.startswith("__"):
                continue
            if sym.is_argument:
                args[name] = to_py(sym.value(f), cap=cap)
            elif sym.is_variable:
                if not declared(sym, frame_id, line) or destroyed(sym, blk, frame_id, line):
                    continue
                locs[name] = to_py(sym.value(f), cap=cap)
        if blk.function is not None:
            break
        blk = blk.superblock
    return args, locs


def lookup_value(name, frames, frame_ids, lines):
    """Find `name` in innermost→outer user frames, then globals. Returns gdb.Value or None."""
    for f, fid, line in zip(frames, frame_ids, lines):
        try:
            sym = gdb.lookup_symbol(name, f.block())[0]
        except (gdb.error, RuntimeError):
            continue
        if sym is None or not (sym.is_variable or sym.is_argument):
            continue
        local = sym.symtab is not None and not sym.is_argument and sym.needs_frame
        if local:
            if not declared(sym, fid, line):
                continue
            blk = owning_block(f, name)
            if blk is not None and destroyed(sym, blk, fid, line):
                continue
        try:
            return sym.value(f) if sym.needs_frame else sym.value()
        except (gdb.error, RuntimeError):
            continue
    for lookup in (gdb.lookup_global_symbol, gdb.lookup_static_symbol):
        try:
            sym = lookup(name)
        except (gdb.error, AttributeError):
            sym = None
        if sym is not None and sym.is_variable:
            try:
                return sym.value()
            except gdb.error:
                pass
    return None


# --------------------------------------------------------------------------
# tiny side-effect-free evaluator for index / key expressions on a line
# --------------------------------------------------------------------------
_UNSAFE = re.compile(r"\+\+|--|(?<![=!<>])=(?!=)|\w\s*\(")


class Unsupported(Exception):
    pass


def c_eval(expr, resolve):
    expr = expr.strip()
    if not expr or _UNSAFE.search(expr.replace(".size()", "")):
        raise Unsupported(expr)
    py = (expr.replace("&&", " and ").replace("||", " or ")
          .replace(".size()", ".__size__"))
    py = re.sub(r"!(?!=)", " not ", py)
    py = re.sub(r"(\d+)(?:LL|ll|L|l|U|u)+\b", r"\1", py)
    tree = ast.parse(py, mode="eval")

    def ev(n):
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant):
            v = n.value
            return v if not isinstance(v, str) or len(v) != 1 else v
        if isinstance(n, ast.Name):
            v = resolve(n.id)
            if v is None:
                raise Unsupported(n.id)
            return v
        if isinstance(n, ast.Attribute):
            base = ev(n.value)
            if n.attr == "__size__":
                return len(base)
            if isinstance(base, dict) and n.attr in base:
                return base[n.attr]
            raise Unsupported(n.attr)
        if isinstance(n, ast.Subscript):
            base, idx = ev(n.value), ev(n.slice)
            if isinstance(base, str) and isinstance(idx, int):
                return base[idx]
            if isinstance(base, list) and isinstance(idx, int) and 0 <= idx < len(base):
                return base[idx]
            raise Unsupported("subscript")
        if isinstance(n, ast.UnaryOp):
            v = ev(n.operand)
            if isinstance(n.op, ast.USub):
                return -v
            if isinstance(n.op, ast.UAdd):
                return v
            if isinstance(n.op, ast.Not):
                return int(not v)
            if isinstance(n.op, ast.Invert):
                return ~v
        if isinstance(n, ast.BinOp):
            a, b = ev(n.left), ev(n.right)
            if isinstance(a, str) and len(a) == 1:
                a = ord(a)
            if isinstance(b, str) and len(b) == 1:
                b = ord(b)
            op = n.op
            if isinstance(op, ast.Add):
                return a + b
            if isinstance(op, ast.Sub):
                return a - b
            if isinstance(op, ast.Mult):
                return a * b
            if isinstance(op, ast.Div):
                if isinstance(a, int) and isinstance(b, int):
                    q = abs(a) // abs(b)
                    return q if (a >= 0) == (b >= 0) else -q
                return a / b
            if isinstance(op, ast.Mod):
                r = abs(a) % abs(b)
                return r if a >= 0 else -r
            if isinstance(op, ast.LShift):
                return a << b
            if isinstance(op, ast.RShift):
                return a >> b
            if isinstance(op, ast.BitAnd):
                return a & b
            if isinstance(op, ast.BitOr):
                return a | b
            if isinstance(op, ast.BitXor):
                return a ^ b
        raise Unsupported(type(n).__name__)

    return ev(tree)


_ASSIGN_AFTER = re.compile(r"\s*(?:=(?!=)|\+=|-=|\*=|/=|%=|\|=|&=|\^=|<<=|>>=|\+\+|--)")
_STR_LIT = re.compile(r'"(?:\\.|[^"\\])*"')


def clean_line(lineno):
    if not (1 <= lineno <= len(SOURCE_LINES)):
        return ""
    s = SOURCE_LINES[lineno - 1].split("//")[0]
    return _STR_LIT.sub('""', s)


def _balanced(s, i, open_c, close_c):
    """s[i] == open_c → returns (inner, index_after_close) or None."""
    depth = 0
    for j in range(i, len(s)):
        if s[j] == open_c:
            depth += 1
        elif s[j] == close_c:
            depth -= 1
            if depth == 0:
                return s[i + 1: j], j + 1
    return None


def scan_reads(line_text, structs, resolve):
    reads, lookups = [], []
    for st in structs:
        name, kind = st["name"], st["type"]
        for m in re.finditer(r"\b%s\b" % re.escape(name), line_text):
            pos = m.end()
            while pos < len(line_text) and line_text[pos] == " ":
                pos += 1
            if kind in ("hash_map", "hash_set"):
                mm = re.match(r"\.\s*(count|find|contains|at)\s*\(", line_text[pos:])
                if mm:
                    got = _balanced(line_text, pos + mm.end() - 1, "(", ")")
                    if got:
                        try:
                            lookups.append({"name": name, "key": c_eval(got[0], resolve)})
                        except Exception:
                            pass
                    continue
                if kind == "hash_map" and pos < len(line_text) and line_text[pos] == "[":
                    got = _balanced(line_text, pos, "[", "]")
                    if got and not _ASSIGN_AFTER.match(line_text[got[1]:]):
                        try:
                            lookups.append({"name": name, "key": c_eval(got[0], resolve)})
                        except Exception:
                            pass
                continue
            if kind in ("array_1d", "array_2d", "dp_1d", "dp_2d", "string"):
                path, end = [], pos
                ok = True
                while end < len(line_text) and line_text[end] == "[":
                    got = _balanced(line_text, end, "[", "]")
                    if not got:
                        ok = False
                        break
                    try:
                        idx = c_eval(got[0], resolve)
                    except Exception:
                        ok = False
                        break
                    if not isinstance(idx, int):
                        ok = False
                        break
                    path.append(idx)
                    end = got[1]
                if ok and path and not _ASSIGN_AFTER.match(line_text[end:]):
                    reads.append({"name": name, "path": path})
    return reads, lookups


# --------------------------------------------------------------------------
# call tracking: entry breakpoints count calls; finish breakpoints get returns
# --------------------------------------------------------------------------
ENTRIES = []
RETURNS = {}  # frame_id -> python return value


class EntryBP(gdb.Breakpoint):
    def __init__(self, spec, fn):
        super().__init__(spec, internal=True)
        self.fn = fn

    def stop(self):
        try:
            caller = gdb.newest_frame().older()
            if caller is not None and is_user_frame(caller):
                ENTRIES.append(self.fn)
        except (gdb.error, RuntimeError):
            pass
        return False


class ReturnBP(gdb.FinishBreakpoint):
    def __init__(self, frame, frame_id):
        super().__init__(frame, internal=True)
        self.frame_id = frame_id

    def stop(self):
        rv = self.return_value
        RETURNS[self.frame_id] = None if rv is None else to_py(rv)
        return False

    def out_of_scope(self):
        pass


class StatementBP(gdb.Breakpoint):
    """Stops at a line-table entry of main.cpp (one per statement fragment)."""

    def __init__(self, addr):
        super().__init__("*0x%x" % addr, internal=True)


def install_statement_breakpoints():
    """Break on every line-table address of main.cpp except function prologues.

    `step` cannot be used: gdb only stops when the *line number* changes, so a
    one-line loop such as `for (...) a[i] *= 2;` would run to completion in a
    single step. Line-table entries split that line into init / cond / body /
    increment, and `continue` between them yields one trace step each. Library
    code runs at full speed in between.
    """
    entries = []
    if CFG.get("statements") and CFG.get("main_address") is not None:
        # raw DWARF table from the driver (objdump); relocate for PIE/ASLR
        main_sym = gdb.lookup_global_symbol("main")
        slide = int(main_sym.value().address) - int(CFG["main_address"])
        entries = [(line, pc + slide) for line, pc in CFG["statements"]]
    else:
        symtab = gdb.selected_frame().find_sal().symtab
        entries = [(e.line, e.pc) for e in symtab.linetable()]
    seen = set()
    for line, pc in entries:
        if line == 0 or pc in seen:
            continue
        seen.add(pc)
        try:
            blk = gdb.block_for_pc(pc)
        except RuntimeError:
            continue
        fn_blk = blk
        while fn_blk is not None and fn_blk.function is None:
            fn_blk = fn_blk.superblock
        if fn_blk is None or fn_blk.start == pc:
            continue  # prologue: arguments are not set up yet
        StatementBP(pc)


def install_entry_breakpoints():
    blk = gdb.selected_frame().block()
    while blk is not None and not blk.is_global:
        blk = blk.superblock
    seen = set()
    for b in (blk, blk.static_block if blk else None):
        if b is None:
            continue
        for sym in b:
            if not sym.is_function or sym.symtab is None:
                continue
            if os.path.basename(sym.symtab.filename) != SOURCE_BASENAME or sym.name == "main":
                continue
            try:
                addr = int(sym.value().address)
            except (gdb.error, TypeError):
                continue
            if addr in seen:
                continue
            seen.add(addr)
            EntryBP("*0x%x" % addr, sym.name.split("(")[0])


# --------------------------------------------------------------------------
# main loop
# --------------------------------------------------------------------------
STATE = {"signal": None, "exit_code": None}


def on_stop(ev):
    if isinstance(ev, gdb.SignalEvent) and ev.stop_signal not in ("SIGTRAP", "SIGINT"):
        STATE["signal"] = ev.stop_signal


def on_exit(ev):
    STATE["exit_code"] = getattr(ev, "exit_code", None)


def alive():
    inf = gdb.selected_inferior()
    return inf is not None and inf.pid != 0 and len(inf.threads()) > 0


def read_capped(path):
    try:
        with open(path, "rb") as fh:
            data = fh.read(STDOUT_CAP + 1)
        return data[:STDOUT_CAP].decode("utf-8", errors="replace")
    except OSError:
        return ""


def main():
    emit({"kind": "header", "version": 1})
    for cmd in ("set pagination off", "set confirm off", "set width 0", "set print pretty off",
                "set print elements 0", "set step-mode off"):
        gdb.execute(cmd)
    if CFG.get("disable_aslr") is False:
        gdb.execute("set disable-randomization off")
    if CFG.get("exec_wrapper"):
        gdb.execute("set exec-wrapper " + CFG["exec_wrapper"])
    for pat in (r"^std::", r"^__gnu_cxx::", r"^__cxx", r"^operator.new", r"^operator.delete"):
        gdb.execute("skip -rfu " + pat, to_string=True)
    gdb.events.stop.connect(on_stop)
    gdb.events.exited.connect(on_exit)

    gdb.execute("tbreak main", to_string=True)
    gdb.execute('run < "%s" > "%s" 2> "%s"' % (CFG["stdin_path"], CFG["stdout_path"], CFG["stderr_path"]),
                to_string=True)
    install_entry_breakpoints()
    install_statement_breakpoints()

    structs = CFG.get("structures", [])
    paths = CFG.get("paths", [])
    watch = CFG.get("watch", [])
    all_frames = bool(CFG.get("capture_all_frames"))
    frame_cap = int(CFG.get("max_frames", 20))

    shadow = []  # [{"id", "fn"}], outermost first
    next_id = [0]
    steps = 0
    truncated, reason = False, None
    escapes = 0

    while True:
        if not alive():
            break
        frames = user_frames()
        if not frames:
            break  # main returned into the C runtime
        if not STATE["signal"] and not is_user_frame(gdb.newest_frame()):
            # stopped outside user code without a signal (should not happen
            # with statement breakpoints) — resume to the next statement
            escapes += 1
            if escapes > 200:
                break
            try:
                gdb.execute("continue", to_string=True)
            except gdb.error:
                break
            continue
        escapes = 0

        # ---- frame identity -------------------------------------------------
        cur = frames[::-1]
        D, P = len(cur), len(shadow)
        k = 0
        while k < min(D, P) and shadow[k]["fn"] == fn_name(cur[k]):
            k += 1
        n_new = max(D - k, min(len(ENTRIES), D - 1 if P else D))
        del ENTRIES[:]
        kept = D - n_new
        popped = []
        for fr in reversed(shadow[kept:]):
            popped.append({"id": fr["id"], "fn": fr["fn"], "return_value": RETURNS.pop(fr["id"], None)})
            for table in (VISITED, COMPLETED, LAST_LINE, RUN_CONTINUES):
                table.pop(fr["id"], None)
            EXITING.discard(fr["id"])
        shadow = shadow[:kept]
        for f in cur[kept:]:
            fid = next_id[0]
            next_id[0] += 1
            shadow.append({"id": fid, "fn": fn_name(f)})
            if f != cur[0]:
                try:
                    ReturnBP(f, fid)
                except (gdb.error, ValueError, RuntimeError):
                    pass

        ids_inner = [fr["id"] for fr in shadow][::-1]
        lines_inner = [f.find_sal().line for f in frames]
        line = lines_inner[0]
        prev_line = LAST_LINE.get(ids_inner[0])
        if prev_line is not None and prev_line != line:
            COMPLETED.setdefault(ids_inner[0], set()).add(prev_line)
        RUN_CONTINUES[ids_inner[0]] = prev_line == line and not popped
        LAST_LINE[ids_inner[0]] = line

        # ---- snapshot -------------------------------------------------------
        frame_out = []
        for depth, (f, fid, fl) in enumerate(zip(frames, ids_inner, lines_inner)):
            rec = {"id": fid, "fn": fn_name(f), "line": fl}
            if depth == 0 or (all_frames and depth < frame_cap):
                rec["args"], rec["locals"] = frame_vars(f, fid, fl)
            frame_out.append(rec)

        def resolve(name):
            v = lookup_value(name, frames, ids_inner, lines_inner)
            return None if v is None else to_py(v, cap=100000, max_depth=2)

        struct_out = {}
        for st in structs:
            v = lookup_value(st["name"], frames, ids_inner, lines_inner)
            if v is None:
                struct_out[st["name"]] = {"found": False}
                continue
            clip = Clip()
            two_d = st["type"] in ("array_2d", "dp_2d")
            cap = STRUCT_CAP_2D if two_d else STRUCT_CAP_1D
            struct_out[st["name"]] = {
                "found": True,
                "ctype": str(v.type.strip_typedefs()),
                "value": to_py(v, cap=cap, clip=clip, max_depth=4),
                "length": container_len(v),
                "truncated": clip.truncated,
            }
        path_out = {}
        for name in paths:
            v = lookup_value(name, frames, ids_inner, lines_inner)
            path_out[name] = None if v is None else to_py(v, cap=STRUCT_CAP_1D, max_depth=3)
        watch_out = {}
        for name in watch:
            v = lookup_value(name, frames, ids_inner, lines_inner)
            if v is not None:
                watch_out[name] = to_py(v)

        try:
            reads, lookups = scan_reads(clean_line(line), structs, resolve)
        except Exception:
            reads, lookups = [], []

        emit({
            "kind": "step",
            "line": line,
            "frames": frame_out,  # innermost first
            "popped": popped,
            "structures": struct_out,
            "paths": path_out,
            "watch": watch_out,
            "reads": reads,
            "lookups": lookups,
            "stdout": read_capped(CFG["stdout_path"]),
            "stderr": read_capped(CFG["stderr_path"]),
            "signal": STATE["signal"],
        })
        steps += 1
        VISITED.setdefault(ids_inner[0], set()).add(line)
        try:
            fn_blk = frames[0].block()
            while fn_blk is not None and fn_blk.function is None:
                fn_blk = fn_blk.superblock
            if fn_blk is not None and block_end_line(fn_blk) == line:
                EXITING.add(ids_inner[0])
        except RuntimeError:
            pass

        if STATE["signal"]:
            break
        if steps >= MAX_STEPS:
            truncated, reason = True, "max_steps"
            break
        if time.monotonic() > WALL_DEADLINE:
            truncated, reason = True, "trace_budget"
            break
        try:
            gdb.execute("continue", to_string=True)
        except gdb.error:
            break

    if alive() and not truncated and not STATE["signal"]:
        try:
            for bp in gdb.breakpoints():
                bp.enabled = False
            gdb.execute("continue", to_string=True)
        except gdb.error:
            pass
    final_out = read_capped(CFG["stdout_path"])
    final_err = read_capped(CFG["stderr_path"])
    if alive():
        try:
            gdb.execute("kill", to_string=True)
        except gdb.error:
            pass
    emit({
        "kind": "footer",
        "steps": steps,
        "truncated": truncated,
        "reason": reason,
        "signal": STATE["signal"],
        "exit_code": STATE["exit_code"],
        "stdout": final_out,
        "stderr": final_err,
    })


try:
    main()
except Exception as exc:  # report tracer bugs instead of dying silently
    emit({"kind": "fatal", "message": "%s: %s" % (type(exc).__name__, exc)})
finally:
    OUT.close()
