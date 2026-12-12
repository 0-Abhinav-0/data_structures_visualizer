import os

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

GOOD = "#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n    vector<int> dp(3, 0);\n    dp[1] = 4;\n    return 0;\n}\n"


def test_trace_rejects_mismatch_with_422():
    r = client.post("/api/trace", json={"source": GOOD, "structures": [{"type": "dp_2d", "hint_variable": "dp"}]})
    assert r.status_code == 422
    assert r.json()["error"]["phase"] == "validate"


def test_request_schema_is_enforced():
    r = client.post("/api/trace", json={"source": GOOD, "structures": [{"type": "nope", "hint_variable": "dp"}]})
    assert r.status_code == 422  # pydantic rejects unknown StructureType


def test_fast_validate_returns_suggestions_without_sandbox():
    src = "int main() {\n    vector<vector<int>> dp(3, vector<int>(4, -1));\n    stack<int> st;\n}\n"
    r = client.post("/api/validate?syntax=false", json={"source": src})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] and body["suggestions"] == {"dp_2d": "dp", "stack": "st"}
    assert not any("Syntax check" in w["message"] for w in body["warnings"])


def test_unknown_trace_404():
    assert client.get("/api/trace/deadbeef/step/0").status_code == 404


@pytest.mark.skipif("TRACELAB_EXECUTOR" not in os.environ, reason="needs a tracer executor")
def test_trace_and_lazy_step_fetch():
    r = client.post("/api/trace", json={"source": GOOD, "structures": [{"type": "dp_1d", "hint_variable": "dp"}]})
    assert r.status_code == 200, r.text
    body = r.json()
    n = len(body["steps"])
    assert n > 0
    step = client.get(f"/api/trace/{body['trace_id']}/step/{n - 1}").json()
    assert step == body["steps"][-1]
    in_scope = [s["structures"]["dp"] for s in body["steps"] if s["structures"]["dp"]["in_scope"]]
    assert in_scope[-1]["value"] == [0, 4, 0]
    # destroyed objects are reported out of scope, never as freed memory
    assert all(v == [0, 0, 0] or v == [0, 4, 0] for v in (s["value"] for s in in_scope))

    v = client.post("/api/validate", json={"source": "int main() { int x = ; }"}).json()
    assert not v["ok"] and v["errors"][0]["line"] == 1
