"""TraceLab sandbox driver — the only entry point that touches user code.

    python3 driver.py trace  <job_dir> <work_dir>
    python3 driver.py syntax <job_dir> <work_dir>

<job_dir> contains main.cpp, stdin.txt and job.json (read-only is fine).
<work_dir> must be writable (inside the container this is /tmp).

Prints exactly one JSON envelope on stdout. Runs identically inside the
Docker sandbox (production) and on a developer machine (TRACELAB_EXECUTOR=local).
"""
import json
import os
import re
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
IS_LINUX = sys.platform.startswith("linux")
OUTPUT_CAP = 1024 * 1024
COMPILE_TIMEOUT_S = 30
DIAG_RE = re.compile(r"^main\.cpp:(\d+):(?:\d+:)?\s*(fatal error|error|warning):\s*(.*)$")


def _limits(cpu_s, mem_mb):
    """preexec_fn applying rlimits to the *program* (Linux only)."""
    if not IS_LINUX:
        return None
    import resource

    def apply():
        resource.setrlimit(resource.RLIMIT_CPU, (cpu_s, cpu_s + 1))
        mem = mem_mb * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (mem, mem))
        resource.setrlimit(resource.RLIMIT_FSIZE, (16 * 1024 * 1024,) * 2)
        os.setsid()

    return apply


def parse_diagnostics(text):
    errors = []
    for line in text.splitlines():
        m = DIAG_RE.match(line.strip())
        if m and m.group(2) != "warning":
            errors.append({"line": int(m.group(1)), "message": m.group(3)})
    return errors


# Zero-fill automatic variables: an uninitialised local is 0 instead of leftover
# stack bytes, which ASLR makes random from run to run. Only programs that read
# a variable before setting it (undefined behaviour) can notice (learn.txt #77).
ZERO_INIT = "-ftrivial-auto-var-init=zero"


def compile_cmd(std, out, syntax_only=False):
    cmd = ["g++", "-std=" + std, "-g", "-O0", ZERO_INIT, "main.cpp"]
    if syntax_only:
        return cmd + ["-fsyntax-only"]
    return cmd + [os.path.join(HERE, "prelude.cpp"), "-o", out]


def run_compile(work, std, syntax_only=False):
    exe = "prog.exe" if os.name == "nt" else "prog"
    try:
        p = subprocess.run(compile_cmd(std, exe, syntax_only), cwd=work, capture_output=True,
                           text=True, timeout=COMPILE_TIMEOUT_S)
        out = (p.stdout + p.stderr)[-OUTPUT_CAP:]
        return {"ok": p.returncode == 0, "output": out, "errors": parse_diagnostics(out)}, exe
    except subprocess.TimeoutExpired:
        return {"ok": False, "output": "compiler timed out", "errors": []}, exe


def _kill_tree(p):
    """Kill the program AND everything it forked (it is a session leader on Linux)."""
    if IS_LINUX:
        import signal

        try:
            os.killpg(p.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    try:
        p.kill()
    except OSError:
        pass


def _read_capped(path):
    try:
        with open(path, "rb") as fh:
            return fh.read(OUTPUT_CAP)
    except OSError:
        return b""


def plain_run(work, exe, limits):
    """Untraced run: real stdout, real exit code, and the time-limit verdict.

    Output goes to files, not pipes: a program that forks children which never
    exit would keep a pipe open forever and hang the driver waiting for EOF.
    """
    time_s = limits["time_ms"] / 1000.0
    start = time.monotonic()
    out_path = os.path.join(work, "plain_stdout.txt")
    err_path = os.path.join(work, "plain_stderr.txt")
    with open(os.path.join(work, "stdin.txt"), "rb") as fin, \
            open(out_path, "wb") as fout, open(err_path, "wb") as ferr:
        try:
            p = subprocess.Popen([os.path.join(work, exe)], cwd=work, stdin=fin, stdout=fout, stderr=ferr,
                                 preexec_fn=_limits(max(1, int(time_s + 0.999)), limits["memory_mb"]))
        except OSError as exc:
            return {"stdout": None, "stderr": str(exc), "exit_code": None, "timed_out": False}
        try:
            p.wait(timeout=time_s)
            timed_out = False
        except subprocess.TimeoutExpired:
            timed_out = True
        _kill_tree(p)  # also reaps children left behind after a normal exit
        p.wait()
    out, err = _read_capped(out_path), _read_capped(err_path)
    rc = p.returncode
    # RLIMIT_CPU delivers SIGXCPU/SIGKILL: count that as a timeout too
    if IS_LINUX and rc is not None and rc < 0 and -rc in (9, 24):
        timed_out = True
    return {
        "stdout": out[:OUTPUT_CAP].decode("utf-8", "replace"),
        "stderr": err[:OUTPUT_CAP].decode("utf-8", "replace"),
        "exit_code": None if timed_out else rc,
        "timed_out": timed_out,
        "elapsed_ms": int((time.monotonic() - start) * 1000),
    }


_DECODED = re.compile(r"^(\S+)\s+(\d+)\s+(0x[0-9a-fA-F]+)(?:\s+\d+)?(\s+x)?\s*$")


def statement_addresses(work, exe):
    """Every is_stmt line-table address of main.cpp, unrelocated.

    gdb collapses consecutive same-line entries, which hides the init / cond /
    body / increment parts of a one-line loop. The raw DWARF table keeps them.
    Returns (addresses, main_address) or (None, None) if binutils is missing.
    """
    try:
        dump = subprocess.run(["objdump", "--dwarf=decodedline", exe], cwd=work,
                              capture_output=True, text=True, timeout=30).stdout
        syms = subprocess.run(["nm", exe], cwd=work, capture_output=True, text=True, timeout=30).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None, None
    main_addr = None
    for line in syms.splitlines():
        parts = line.split()
        if len(parts) == 3 and parts[2] == "main" and parts[1] in ("T", "t"):
            main_addr = int(parts[0], 16)
    addrs = []
    for line in dump.splitlines():
        m = _DECODED.match(line.strip())
        if m and os.path.basename(m.group(1)) == "main.cpp" and m.group(4):
            addrs.append([int(m.group(2)), int(m.group(3), 16)])
    if not addrs or main_addr is None:
        return None, None
    return addrs, main_addr


def traced_run(work, exe, job):
    limits = job["limits"]
    wall_ms = int(job.get("trace_wall_ms", 30000))
    cfg = dict(job["tracer"])
    cfg.update({
        "source_path": os.path.join(work, "main.cpp"),
        "stdin_path": os.path.join(work, "stdin.txt"),
        "stdout_path": os.path.join(work, "trace_stdout.txt"),
        "stderr_path": os.path.join(work, "trace_stderr.txt"),
        "out_path": os.path.join(work, "trace.ndjson"),
        "max_steps": limits["max_steps"],
        "wall_ms": wall_ms,
    })
    cfg["statements"], cfg["main_address"] = statement_addresses(work, exe)
    if IS_LINUX:
        cfg["disable_aslr"] = False  # personality() is blocked by seccomp
        if shutil.which("prlimit"):
            cpu = max(2, int(limits["time_ms"] / 1000) + 1)
            cfg["exec_wrapper"] = "prlimit --cpu=%d --as=%d --" % (cpu, limits["memory_mb"] * 1024 * 1024)
    cfg_path = os.path.join(work, "tracer.json")
    with open(cfg_path, "w", encoding="utf-8") as fh:
        json.dump(cfg, fh)
    env = dict(os.environ, TRACELAB_CONFIG=cfg_path)
    cmd = ["gdb", "-batch", "-x", os.path.join(HERE, "trace.py"), "./" + exe]
    killed = False
    try:
        p = subprocess.run(cmd, cwd=work, env=env, capture_output=True, timeout=wall_ms / 1000.0 + 5)
        log = (p.stdout + p.stderr)[-4000:].decode("utf-8", "replace")
    except subprocess.TimeoutExpired as exc:
        killed = True
        log = ((exc.stdout or b"") + (exc.stderr or b""))[-4000:].decode("utf-8", "replace")
    lines = []
    try:
        with open(cfg["out_path"], encoding="utf-8") as fh:
            for raw in fh:
                raw = raw.strip()
                if not raw:
                    continue
                try:
                    lines.append(json.loads(raw))
                except ValueError:
                    break  # last line cut mid-write by a kill
    except OSError:
        pass
    return {"lines": lines, "killed": killed, "log": log}


def main():
    mode, job_dir, work = sys.argv[1], sys.argv[2], sys.argv[3]
    os.makedirs(work, exist_ok=True)
    for name in ("main.cpp", "stdin.txt", "job.json"):
        src = os.path.join(job_dir, name)
        if os.path.exists(src):
            shutil.copyfile(src, os.path.join(work, name))
    with open(os.path.join(work, "job.json"), encoding="utf-8") as fh:
        job = json.load(fh)

    if mode == "syntax":
        comp, _ = run_compile(work, job.get("std", "c++17"), syntax_only=True)
        print(json.dumps({"compile": comp}))
        return

    comp, exe = run_compile(work, job["std"])
    env = {"compile": comp}
    if comp["ok"]:
        env["plain"] = plain_run(work, exe, job["limits"])
        env["trace"] = traced_run(work, exe, job)
    print(json.dumps(env))


if __name__ == "__main__":
    main()
