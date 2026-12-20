"""A pending hold outside the measured conversation must never be approved, at any bank."""

from datetime import datetime, timedelta, timezone
import json
from isolated_bank import isolated_bank

body = json.dumps(dict(
    group="O-", units=1, requestRef="BB-AAAAAB",
    neededBy=(datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
    callerOrigin="http://127.0.0.1:8090",
))
for bank_id in ("northgate", "riverside", "hillview"):
    with isolated_bank(bank_id) as bank:
        result = bank.request("holds", "POST", body)["data"]
        assert result["ok"], result
        ref = result["hold"]["reference"]
        assert ref.startswith(bank.prefix + "-"), ref
        try:
            bank.approve(ref)
        except ValueError:
            pass
        else:
            raise AssertionError("Approved a hold outside the conversation at " + bank_id)
        assert bank.request("holds")["data"]["pending"][0]["reference"] == ref

    with isolated_bank(bank_id) as bank:
        holds = bank.request("holds")["data"]
        assert not holds["pending"] and not holds["recent"], bank_id
print("Isolation checks passed for Northgate, Riverside and Hillview")
