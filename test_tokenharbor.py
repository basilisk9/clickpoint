"""Smoke test for the TokenHarbor OpenAI-compatible endpoint.

Usage:
    $env:TOKENHARBOR_API_KEY = "thk_live_..."
    python test_tokenharbor.py

The key is read from the environment so it is never stored in this file.
"""

import os
import sys

import requests

BASE_URL = "https://tokenharbor.ai/v1"
DEFAULT_MODEL = "mimo-v2.6-flash:free"


def main() -> None:
    api_key = os.environ.get("TOKENHARBOR_API_KEY", "").strip()
    if not api_key:
        sys.exit("Set TOKENHARBOR_API_KEY before running this script.")

    model = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_MODEL
    print(f"model requested: {model}")

    try:
        response = requests.post(
            f"{BASE_URL}/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "messages": [{"role": "user", "content": "Reply with exactly: OK"}],
                "max_tokens": 64,
                "stream": False,
            },
            timeout=60,
        )
    except requests.RequestException as exc:
        print(f"Request failed: {exc}")
        return

    print(f"HTTP {response.status_code}")
    try:
        body = response.json()
    except ValueError:
        print(response.text[:1000])
        return

    if response.ok:
        choice = (body.get("choices") or [{}])[0]
        message = choice.get("message") or {}
        print("model:", body.get("model"))
        print("content:", repr(message.get("content")))
        print("finish_reason:", choice.get("finish_reason"))
        print("usage:", body.get("usage"))
    else:
        text = str(body)
        print("error:", text[:1200])


if __name__ == "__main__":
    main()
