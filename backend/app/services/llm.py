"""
Local language model that gives Nova a natural, human voice.

Runs Qwen2.5-1.5B-Instruct on this computer (Apple MPS, CUDA or CPU).
No external LLM API is called.

The model only REPHRASES what Nova has already decided to say. The technical
content (questions, follow ups, explanations) always comes from the RAG
knowledge base and is never generated here. If the model is not downloaded,
still loading, or disabled, `phrase()` returns the template text unchanged.
"""

import logging
import threading
from typing import Optional

from app.core.config import settings

log = logging.getLogger("nova.llm")

_model = None
_tokenizer = None
_device = "cpu"
_lock = threading.Lock()
_status = "off"  # off | loading | ready | failed

PERSONA = (
    "You paraphrase lines spoken by Nova, a friendly interviewer in a live mock technical interview. "
    "Write the same sentence in different, natural spoken words. Keep the exact meaning, tone and every name and role. "
    "If the line is mixed feedback, keep it mixed; never turn it into praise. "
    "Do not add facts, questions, offers or emojis. Keep it about the same length. Output only the paraphrase."
)


def status() -> str:
    return _status


def load_in_background() -> None:
    """Start loading the model on a background thread so the API starts instantly."""
    global _status
    if not settings.LLM_ENABLED or _status in ("loading", "ready"):
        return
    _status = "loading"
    threading.Thread(target=_load, daemon=True).start()


def _load() -> None:
    global _model, _tokenizer, _device, _status
    try:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        if torch.backends.mps.is_available():
            _device, dtype = "mps", torch.float16
        elif torch.cuda.is_available():
            _device, dtype = "cuda", torch.float16
        else:
            _device, dtype = "cpu", torch.float32

        # local_files_only: never download during a request; the model is fetched once at setup
        _tokenizer = AutoTokenizer.from_pretrained(settings.LLM_MODEL, local_files_only=True)
        _model = AutoModelForCausalLM.from_pretrained(settings.LLM_MODEL, torch_dtype=dtype, local_files_only=True)
        _model.to(_device).eval()
        _status = "ready"
        generate("Paraphrase: Hello.", max_new_tokens=8)  # warm up so the first real reply is fast
        log.warning("Nova LLM ready on %s", _device)
    except Exception as exc:  # model missing or no memory: templates still work
        _status = "failed"
        log.warning("Nova LLM not available, using templates (%s)", exc)


def generate(instruction: str, max_new_tokens: int = 60) -> Optional[str]:
    """Run the model once. Returns None if it is not ready."""
    if _status != "ready":
        return None
    import torch

    messages = [{"role": "system", "content": PERSONA}, {"role": "user", "content": instruction}]
    prompt = _tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    inputs = _tokenizer(prompt, return_tensors="pt").to(_device)
    with _lock, torch.no_grad():
        output = _model.generate(
            **inputs,
            max_new_tokens=max_new_tokens,
            do_sample=True,
            temperature=0.5,
            top_p=0.9,
            pad_token_id=_tokenizer.eos_token_id,
        )
    text = _tokenizer.decode(output[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True)
    return text.strip().strip('"').strip()


def phrase(template: str, context: str = "") -> str:
    """Say `template` in Nova's own words. Falls back to the template on any problem."""
    instruction = f"Paraphrase: {template}"
    if context:
        instruction = f"({context})\n{instruction}"
    try:
        text = generate(instruction)
    except Exception as exc:
        log.warning("LLM generation failed: %s", exc)
        return template
    if not text or len(text.split()) > 45 or "?" in text and "?" not in template:
        return template  # guard: too long, or it invented a question
    return text
