"""A process-local copy of the migrated sample database for browser tests."""

from contextlib import contextmanager
import json
from pathlib import Path
import re
import subprocess

API = "http://localhost:8081/api/"


class TestBank:
    def __init__(self, process):
        self.process = process
        self.created = set()

    def request(self, path, method="GET", body=None):
        process = self.process
        process.stdin.write(
            json.dumps(dict(path=path, method=method, body=body)) + "\n"
        )
        process.stdin.flush()
        return json.loads(process.stdout.readline())

    def handle(self, route):
        req = route.request
        path = req.url.removeprefix(API)
        if not req.url.startswith(API):
            raise ValueError("Expected a bank API call")
        # Never forward cookies, headers, model requests or browser state.
        response = self.request(path, req.method, req.post_data)
        data = response["data"]
        if (
            path == "holds"
            and req.method == "POST"
            and data.get("ok")
            and not data["duplicate"]
        ):
            self.created.add(data["hold"]["reference"])
        return route.fulfill(
            status=response["status"], json=data, headers={"cache-control": "no-store"}
        )

    def approve(self, reference):
        if reference not in self.created or not re.fullmatch(
            "NGH-[A-Z0-9]{6}", reference
        ):
            raise ValueError("Only a hold created by this run can be approved")
        result = self.request(f"holds/{reference}/approve", "POST")["data"]
        assert result["ok"] and result["hold"]["status"] == "approved"
        self.created.remove(reference)
        return reference


@contextmanager
def isolated_bank():
    root = Path(__file__).resolve().parents[1]
    with subprocess.Popen(
        ["node", "scripts/test-bank.mjs"],
        cwd=root,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as process:
        try:
            yield TestBank(process)
        finally:
            process.stdin.close()
