"""Python mirror of packages/types/src/index.ts.

The TypeScript file is the source of truth. tests/test_contract.py parses it
and fails if any enum value here drifts.
"""
from __future__ import annotations

from enum import Enum
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


class StructureType(str, Enum):
    # v1
    ARRAY_1D = "array_1d"
    ARRAY_2D = "array_2d"
    STRING = "string"
    DP_1D = "dp_1d"
    DP_2D = "dp_2d"
    STACK = "stack"
    QUEUE = "queue"
    HASH_MAP = "hash_map"
    HASH_SET = "hash_set"
    # v2
    LINKED_LIST = "linked_list"
    HEAP = "heap"
    TREE_BINARY = "tree_binary"
    GRAPH = "graph"
    RECURSION_TREE = "recursion_tree"
    UNION_FIND = "union_find"
    TRIE = "trie"
    BITMASK = "bitmask"
    # v3
    SEGMENT_TREE = "segment_tree"


V1_STRUCTURE_TYPES = {
    StructureType.ARRAY_1D,
    StructureType.ARRAY_2D,
    StructureType.STRING,
    StructureType.DP_1D,
    StructureType.DP_2D,
    StructureType.STACK,
    StructureType.QUEUE,
    StructureType.HASH_MAP,
    StructureType.HASH_SET,
}

# enabled in 2.0.0 (approved by the project owner)
V2_STRUCTURE_TYPES = {
    StructureType.LINKED_LIST,
    StructureType.TREE_BINARY,
    StructureType.GRAPH,
    StructureType.HEAP,
    StructureType.RECURSION_TREE,
}

SUPPORTED_STRUCTURE_TYPES = V1_STRUCTURE_TYPES | V2_STRUCTURE_TYPES


class ViewType(str, Enum):
    CALL_STACK = "call_stack"
    BACKTRACK_PATH = "backtrack_path"


Overlay = Literal["visited", "window", "distance", "parent", "indegree"]


class StructureHint(BaseModel):
    type: StructureType
    hint_variable: str
    primary: Optional[bool] = None
    ordered: Optional[bool] = None
    deque: Optional[bool] = None
    circular: Optional[bool] = None
    doubly: Optional[bool] = None
    chars_only: Optional[bool] = None
    overlay: Optional[Overlay] = None
    mode: Optional[Literal["memo", "tab"]] = None

    def flags(self) -> dict[str, Any]:
        return self.model_dump(exclude={"type", "hint_variable"}, exclude_none=True)


class ViewHint(BaseModel):
    type: ViewType
    hint_variable: Optional[str] = None
    include: Optional[list[str]] = None
    max_depth: Optional[int] = Field(default=None, ge=1, le=200)


class TraceLimits(BaseModel):
    time_ms: int = Field(default=2000, ge=100, le=10000)
    memory_mb: int = Field(default=256, ge=16, le=1024)
    max_steps: int = Field(default=5000, ge=1, le=20000)


class TraceRequest(BaseModel):
    language: Literal["cpp"] = "cpp"
    std: Literal["c++17", "c++20"] = "c++17"
    source: str = Field(max_length=100_000)
    stdin: str = Field(default="", max_length=1_000_000)
    structures: list[StructureHint] = Field(default_factory=list, max_length=8)
    views: list[ViewHint] = Field(default_factory=list, max_length=2)
    watch: list[str] = Field(default_factory=list, max_length=16)
    limits: TraceLimits = Field(default_factory=TraceLimits)


class ValidateRequest(BaseModel):
    source: str = Field(max_length=100_000)
    structures: list[StructureHint] = Field(default_factory=list)
    views: list[ViewHint] = Field(default_factory=list)


class ValidateIssue(BaseModel):
    line: Optional[int] = None
    message: str


class ValidateResponse(BaseModel):
    ok: bool
    errors: list[ValidateIssue] = Field(default_factory=list)
    warnings: list[ValidateIssue] = Field(default_factory=list)
    suggestions: dict[str, str] = Field(default_factory=dict)


class TraceError(BaseModel):
    phase: Literal["compile", "run", "trace", "validate"]
    message: str
    line: Optional[int] = None


# TraceStep / TraceEvent are produced as plain dicts by app.postprocess (they
# are large and hot); their shape is pinned by tests/test_contract.py.
TRACE_EVENT_KINDS = {
    "var_write",
    "structure_write",
    "structure_read",
    "stack_push",
    "stack_pop",
    "queue_push",
    "queue_pop",
    "map_insert",
    "map_erase",
    "map_lookup",
    "frame_push",
    "frame_pop",
    "frame_update",
    "path_push",
    "path_pop",
    "path_replace",
    "return_value",
}

TRACE_STEP_KEYS = {
    "step",
    "line",
    "file",
    "stdout_so_far",
    "stderr_so_far",
    "locals",
    "structures",
    "views",
    "events",
}
