"""A process-local copy of the migrated sample database for browser tests."""

from contextlib import contextmanager
import json
from pathlib import Path
import re
import subprocess

API = "http://localhost:8081/api/"


class TestBank:
    def __init__(self, process, site):
        self.api = site["origins"]["local"] + "/api/"
        self.prefix = site["holdPrefix"]
        self.process = process
        self.created = set()

    def request(self, path, method="GET", body=None, headers=None):
        process = self.process
        process.stdin.write(
            json.dumps(dict(path=path, method=method, body=body, headers=headers or {})) + "\n"
        )
        process.stdin.flush()
        return json.loads(process.stdout.readline())

    def handle(self, route):
        req = route.request
        path = req.url.removeprefix(self.api)
        if not req.url.startswith(self.api):
            raise ValueError("Expected a bank API call")
        # Only where the request came from (test-bank.mjs keeps an allowlist), never
        # cookies, authorization, model requests or browser state.
        h = req.all_headers()
        where = {k: h[k] for k in ("origin", "referer", "user-agent", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest") if k in h}
        response = self.request(path, req.method, req.post_data, where)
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

    def audit(self):
        """The disposable bank's audit log, including each write's origin and headers."""
        return self.request("__audit")["data"]

    def approve(self, reference):
        if reference not in self.created or not re.fullmatch(
            self.prefix + r"-[A-Z0-9]{6}", reference
        ):
            raise ValueError("Only a hold created by this run can be approved")
        result = self.request(f"holds/{reference}/approve", "POST")["data"]
        assert result["ok"] and result["hold"]["status"] == "approved"
        self.created.remove(reference)
        return reference


@contextmanager
def isolated_bank(bank_id="northgate"):
    root = Path(__file__).resolve().parents[1]
    sites = {p.stem: json.loads(p.read_text()) for p in (root / "sites").glob("*.json")}
    site = sites[bank_id]
    if site["kind"] != "bank":
        raise ValueError("Expected a bank")
    with subprocess.Popen(
        ["node", "scripts/test-bank.mjs", bank_id],
        cwd=root,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as process:
        try:
            yield TestBank(process, site)
        finally:
            process.stdin.close()
