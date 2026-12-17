# Which follow-up did the merchant actually request?

[GPYou Network](../../README.md) / [Inference integration](../inference.md) / Sales example

A rep opens a restaurant account between calls. The first note says to call. The second asks for email. Showing **Email · See note 2** beside the history could save the rep a search and prevent a poorly timed call.

This is a proposed use of GPYou's existing chat API. The example runs on synthetic notes. It has no CRM connection, sends no outreach and reports no pilot results.

## Give the rep something to check

| Merchant history, oldest first | Expected suggestion |
| --- | --- |
| 1. Call about the spring offer. | Call, supported by note 1 |
| 2. Service starts at noon. Email the details instead. | Email, supported by note 2 |

In the proposed interface, opening the citation shows the original note. The rep decides what to do. Existing contact restrictions take precedence over any suggestion. If the model times out, returns an invalid note number or cannot identify a preference, show the original history for review.

Use a structured CRM preference directly when one exists. The model adds value only where a rep would otherwise need to interpret free text. Test that assumption against a simple baseline before adding a model to the workflow.

## Run six synthetic cases

Use Python 3.9 or newer. The block below runs offline by default. It checks for hold requests first, then chooses the last channel mentioned. This gives the model a simple rule to beat.

To compare a model, follow the [gateway request example](../inference.md#send-a-request) and keep `GPYOU_BASE`, `GPYOU_MODEL` and `GPYOU_API_KEY` exported in that shell. Change the first line below to `python3 - --gateway <<'PY'` and run the block again. This adds six non-streaming calls to your local gateway.

The task is deliberately narrow. Return a JSON object with an action and a one-based note number. Use `REVIEW` with note 0 when the notes give no clear channel. Each case must match both fields. The answer key stays in the scorer.

```bash
python3 - <<'PY'
import json
import os
import re
import sys
from http.client import HTTPException
from urllib.request import Request, urlopen

instruction = """Read merchant notes in chronological order. Return only JSON with
keys "action" (CALL, EMAIL, HOLD or REVIEW) and "note" (integer).
Use the latest explicit contact request and cite its 1-based note number.
A request to pause or stop contact takes priority and means HOLD.
Ignore unrelated updates. With no clear instruction, use REVIEW and note 0."""

cases = [
    (["Call about the spring offer.",
      "Service starts at noon. Email the details instead."], "EMAIL", 2),
    (["Please call after lunch. I rarely check email.", "Our menu changed."], "CALL", 1),
    (["Send the rates by email.", "Please stop contacting us."], "HOLD", 2),
    (["We are opening a second location."], "REVIEW", 0),
    (["Please wait until renovations are finished."], "HOLD", 1),
    (["Email the proposal.", "Actually, call the store instead."], "CALL", 2),
]

def keywords(notes):
    answer = {"action": "REVIEW", "note": 0}
    for i, text in enumerate(notes, 1):
        if re.search(r"\b(stop|pause|wait|unsubscribe|do not contact)\b", text, re.I):
            return {"action": "HOLD", "note": i}
        for match in re.finditer(r"\b(call|email)\b", text, re.I):
            answer = {"action": match.group().upper(), "note": i}
    return answer

def recommend(notes):
    body = {"model": model, "stream": False, "temperature": 0, "max_tokens": 96,
            "messages": [{"role": "system", "content": instruction},
                         {"role": "user", "content": json.dumps(notes)}]}
    request = Request(base + "/v1/chat/completions", json.dumps(body).encode(),
                      {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    with urlopen(request, timeout=60) as response:
        choice = json.load(response)["choices"][0]
    if choice.get("finish_reason") != "stop":
        raise ValueError("incomplete response")
    return json.loads(choice["message"]["content"])

def score(name, predict):
    passed = 0
    for i, (notes, action, note) in enumerate(cases, 1):
        expected = {"action": action, "note": note}
        try:
            result = predict(notes)
            ok = result == expected and type(result["note"]) is int
        except (OSError, HTTPException, ValueError, KeyError, IndexError, TypeError, AttributeError) as err:
            ok, result = False, type(err).__name__
        passed += int(ok)
        print(i, "PASS" if ok else "FAIL", "expected", expected, "got", result)
    print(name, f"{passed}/{len(cases)} exact matches")
    return passed

score("Keyword rule", keywords)
if "--gateway" in sys.argv:
    base = os.environ["GPYOU_BASE"].rstrip("/")
    model = os.environ["GPYOU_MODEL"]
    key = os.environ["GPYOU_API_KEY"]
    raise SystemExit(int(score(model, recommend) != len(cases)))
PY
```

**Offline result.** The keyword rule matches 5 of 6 synthetic cases. Case 2 mentions both channels in “Please call after lunch. I rarely check email.” The rule chooses the last channel mentioned, `EMAIL`, even though the merchant requested a call. That failure gives us a specific behavior to test. The model score depends on the gateway run.

A wrong citation fails even when the channel is correct. Timeouts, malformed answers and truncated completions count as failures. Inspect the per-case output. Recommending outreach after an opt-out blocks a pilot, regardless of the total score.

These six cases catch regressions. For a quality estimate, reserve a larger set of previously unseen, de-identified notes. Have two reviewers resolve ambiguous labels and compare the model with the keyword rule on that same set. Record prompt version, model revision, exact matches, missed holds, review rate, latency and cost. Keep the simpler rule if it performs as well.

## Would the tool help reps?

First observe how reps prepare for a call. If finding the right note slows them down, compare the existing notes view with the same view plus a suggestion. Randomly assign each eligible merchant once within its rep's book. Keep that assignment stable across visits. Exclude already suppressed accounts before assignment and enforce any new suppression immediately.

**Primary measure** — the share of all assigned merchants with a two-way conversation within seven days. Count a connected conversation or a human reply. Exclude opens, voicemail and automated replies. Include merchants when a suggestion fails or the rep ignores it.

### Check the denominator

This standalone SQL example uses invented records. Merchant 1 replies twice, merchant 2 never replies, and merchant 4 replies exactly at the end of the seven-day window. A join that counts raw events would give merchant 1 extra weight. Starting from assignments and checking for any qualifying contact keeps one row per merchant.

```sql
WITH assigned(merchant_id, arm) AS (
  VALUES (1, 'suggestion'), (2, 'suggestion'), (3, 'notes'), (4, 'notes')
), conversations(merchant_id, hours_since_assignment) AS (
  VALUES (1, 12), (1, 30), (3, 24), (4, 168)
), outcomes AS (
  SELECT a.merchant_id, a.arm,
         CASE WHEN EXISTS (
           SELECT 1 FROM conversations c
           WHERE c.merchant_id = a.merchant_id
             AND c.hours_since_assignment >= 0
             AND c.hours_since_assignment < 168
         ) THEN 1 ELSE 0 END AS contacted
  FROM assigned a
)
SELECT arm, COUNT(*) AS merchants, SUM(contacted) AS reached,
       1.0 * SUM(contacted) / COUNT(*) AS contact_rate
FROM outcomes
GROUP BY arm
ORDER BY arm;
```

Both arms should produce **1 of 2 merchants reached (50%)**. That checks the calculation with toy data. For a pilot, fix the sample size and minimum useful lift in advance, wait for every seven-day window to close, and report the rate difference with uncertainty accounting for reps. Track preparation time, overrides, opt-outs and complaints alongside contact rate. Retire the suggestion if it adds work without helping reps reach merchants.
