"""Проверка доступности бесплатных моделей OpenRouter через proxy worker.

Скрипт запрашивает список моделей у OpenRouter (через WORKER_URL), оставляет
только бесплатные (`:free`) и проверяет каждую реальным запросом
`/v1/chat/completions`. Помечает, какие из них поддерживают изображения.

Запуск из папки mylofi:
    python scripts/test_openrouter_models.py
    python scripts/test_openrouter_models.py --only-vision
"""

import argparse
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
load_dotenv()

OPENROUTER_KEY = os.getenv("OPEN_ROUTER_API_KEY")
PROXY_URL = (
    os.getenv("WORKER_URL") or "https://inspectorgpt.classname1984.workers.dev"
).rstrip("/")

REQUEST_TIMEOUT = 20
MAX_WORKERS = 6


def get_free_models(only_vision: bool = False):
    """Вернуть список бесплатных моделей OpenRouter с метаданными."""
    url = f"{PROXY_URL}/v1/models"
    headers = {"Authorization": f"Bearer {OPENROUTER_KEY}"}
    try:
        res = requests.get(url, headers=headers, timeout=15)
        if res.status_code != 200:
            print(f"❌ Ошибка получения списка моделей OpenRouter: {res.status_code}")
            return []

        data = res.json()
        models = []
        for m in data.get("data", []):
            model_id = m.get("id", "")
            if not model_id.endswith(":free"):
                continue

            architecture = m.get("architecture") or {}
            modality = architecture.get("modality", "") or ""
            input_modalities = architecture.get("input_modalities") or []
            is_vision = "image" in modality.lower() or "image" in [
                item.lower() for item in input_modalities
            ]

            if only_vision and not is_vision:
                continue

            models.append(
                {
                    "id": model_id,
                    "name": m.get("name", model_id),
                    "modality": modality,
                    "context_length": m.get("context_length"),
                    "is_vision": is_vision,
                }
            )
        return sorted(models, key=lambda item: item["id"])
    except Exception as e:
        print(f"❌ Исключение при получении моделей OpenRouter: {e}")
        return []


def test_model(model_id: str):
    """Отправить минимальный запрос и вернуть (работает, детали)."""
    url = f"{PROXY_URL}/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {OPENROUTER_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model_id,
        "messages": [{"role": "user", "content": "Say OK"}],
        "temperature": 0,
    }

    last_detail = "нет ответа"
    for attempt in range(2):
        try:
            response = requests.post(
                url, headers=headers, json=payload, timeout=REQUEST_TIMEOUT
            )
            if response.status_code != 200:
                body = response.text.strip().replace("\n", " ")[:160]
                last_detail = f"HTTP {response.status_code}: {body}"
                # 429 у free-моделей часто временный — одна повторная попытка.
                if response.status_code == 429 and attempt == 0:
                    time.sleep(3)
                    continue
                return False, last_detail

            data = response.json()
            choices = data.get("choices") or []
            if not choices:
                return False, "пустой ответ (нет choices)"

            message = choices[0].get("message") or {}
            content = message.get("content")
            if isinstance(content, list):
                content = " ".join(
                    part.get("text", "")
                    for part in content
                    if isinstance(part, dict)
                )
            text = content or ""
            if not text.strip():
                # Некоторые reasoning-модели отдают размышления отдельным полем.
                text = (
                    message.get("reasoning_content")
                    or message.get("reasoning")
                    or ""
                )
            if not text.strip():
                return False, "пустой текст ответа"
            return True, text.strip().replace("\n", " ")[:60]
        except Exception as e:
            last_detail = f"{type(e).__name__}: {e}"
    return False, last_detail


def main():
    parser = argparse.ArgumentParser(description="Проверка free-моделей OpenRouter")
    parser.add_argument(
        "--only-vision",
        action="store_true",
        help="проверять только модели, поддерживающие изображения",
    )
    args = parser.parse_args()

    if not OPENROUTER_KEY:
        print("❌ OPEN_ROUTER_API_KEY не задан в окружении/.env")
        sys.exit(1)

    print("=" * 65)
    print("ПРОВЕРКА БЕСПЛАТНЫХ МОДЕЛЕЙ OPENROUTER ЧЕРЕЗ PROXY WORKER")
    print("=" * 65)
    print(f"Proxy: {PROXY_URL}")

    print("\n🔍 Запрашиваем список free-моделей OpenRouter...")
    models = get_free_models(only_vision=args.only_vision)
    print(f"   Найдено free-моделей: {len(models)}")
    if not models:
        return

    working = []
    failed = []

    print("\nТЕСТИРОВАНИЕ МОДЕЛЕЙ")
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
        futures = {executor.submit(test_model, m["id"]): m for m in models}
        for future in as_completed(futures):
            model = futures[future]
            ok, detail = future.result()
            mark = "✅" if ok else "❌"
            kind = "vision" if model["is_vision"] else "text"
            print(f"{mark} {model['id']} [{kind}]: {detail}")
            if ok:
                working.append(model)
            else:
                failed.append((model, detail))

    working.sort(key=lambda item: item["id"])
    working_vision = [m for m in working if m["is_vision"]]
    working_text = [m for m in working if not m["is_vision"]]

    print("\n" + "=" * 65)
    print("РЕЗУЛЬТАТЫ ПРОВЕРКИ FREE-МОДЕЛЕЙ OPENROUTER:")
    print("=" * 65)

    print(f"\n✅ Рабочие Free Vision ({len(working_vision)}):")
    for m in working_vision:
        print(f"  - '{m['id']}' (modality: {m['modality'] or 'n/a'})")

    print(f"\n✅ Рабочие Free Text ({len(working_text)}):")
    for m in working_text:
        print(f"  - '{m['id']}'")

    if failed:
        print(f"\n❌ Не ответили ({len(failed)}):")
        for model, detail in sorted(failed, key=lambda item: item[0]["id"]):
            print(f"  - '{model['id']}': {detail}")


if __name__ == "__main__":
    main()
