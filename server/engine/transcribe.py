# Multi-language speech -> sentence-level transcript with word timestamps.
# Supports mlx-whisper (Apple Silicon), faster-whisper (Linux/CPU), whisper.cpp (env-only),
# openai-stt, and mock mode. Binary and model paths come strictly from environment variables.
import sys
import json
import re
import os
import platform
import wave
import shutil
import subprocess
import tempfile

wav, out = sys.argv[1], sys.argv[2]
work_dir = os.path.dirname(os.path.abspath(out))
words_file = os.path.join(work_dir, "words.json")
whisper_meta_file = os.path.join(work_dir, "whisper_meta.json")
provider = os.environ.get("WHISPER_PROVIDER", "auto").lower()
model_name = os.environ.get("WHISPER_MODEL", "mlx-community/whisper-base-mlx")
_raw_lang = (os.environ.get("SOURCE_LANG") or "auto").strip().lower().split("-")[0].split("_")[0]
source_lang = "auto" if _raw_lang in ("", "auto", "und", "zxx") else _raw_lang
prompt = os.environ.get("WHISPER_PROMPT") or ""
chunk_seconds = max(30, int(os.environ.get("WHISPER_CHUNK_SECONDS", "300")))


def choose_provider():
    if provider != "auto":
        return provider
    if platform.system() == "Darwin" and platform.machine() == "arm64":
        return "mlx"
    return "faster-whisper"


def wav_duration(path):
    with wave.open(path, "rb") as w:
        return w.getnframes() / float(w.getframerate() or 16000)


def split_wav_chunks(wav_path, chunk_sec, chunks_dir):
    os.makedirs(chunks_dir, exist_ok=True)
    parts = []
    with wave.open(wav_path, "rb") as src:
        params = src.getparams()
        fr = params.framerate
        frames_per_chunk = int(chunk_sec * fr)
        idx = 0
        offset_sec = 0.0
        while True:
            frames = src.readframes(frames_per_chunk)
            if not frames:
                break
            chunk_wav = os.path.join(chunks_dir, f"chunk_{idx:04d}.wav")
            with wave.open(chunk_wav, "wb") as dst:
                dst.setparams(params)
                dst.writeframes(frames)
            actual_sec = len(frames) / float(fr * params.sampwidth * params.nchannels)
            parts.append((idx, offset_sec, chunk_wav))
            offset_sec += actual_sec
            idx += 1
    return parts


def transcribe_mlx(chunk_wav):
    import mlx_whisper
    kwargs = {
        "path_or_hf_repo": model_name,
        "word_timestamps": True,
        "condition_on_previous_text": False,
        "initial_prompt": prompt or None,
    }
    if source_lang and source_lang != "auto":
        kwargs["language"] = source_lang
    r = mlx_whisper.transcribe(chunk_wav, **kwargs)
    detected = (r.get("language") or source_lang or "en").lower()
    words = [
        {"word": w["word"], "start": float(w["start"]), "end": float(w["end"])}
        for s in r.get("segments", [])
        for w in s.get("words", [])
        if w.get("word", "").strip()
    ]
    return words, detected


def transcribe_faster_whisper(chunk_wav):
    from faster_whisper import WhisperModel
    fw_model = "large-v3-turbo" if "mlx-community" in model_name else model_name
    model = WhisperModel(fw_model, device="auto", compute_type="int8")
    kwargs = {
        "word_timestamps": True,
        "condition_on_previous_text": False,
        "initial_prompt": prompt or None,
    }
    if source_lang and source_lang != "auto":
        kwargs["language"] = source_lang
    segments, info = model.transcribe(chunk_wav, **kwargs)
    detected = (getattr(info, "language", None) or source_lang or "en").lower()
    out_words = []
    for seg in segments:
        for w in (seg.words or []):
            if w.word.strip():
                out_words.append({"word": w.word, "start": float(w.start), "end": float(w.end)})
    return out_words, detected


def transcribe_whisper_cpp(chunk_wav):
    bin_path = os.environ.get("WHISPER_CPP_BIN") or shutil.which("whisper-cli")
    model_path = os.environ.get("WHISPER_CPP_MODEL") or ""
    if not bin_path or not shutil.which(bin_path):
        raise RuntimeError("whisper.cpp binary not found. Set WHISPER_CPP_BIN or install whisper-cpp.")
    if not model_path or not os.path.isfile(model_path):
        raise RuntimeError("whisper.cpp model missing. Set WHISPER_CPP_MODEL=/path/to/ggml-base.bin.")
    with tempfile.TemporaryDirectory(prefix="subdrop-wcpp-") as td:
        out_prefix = os.path.join(td, "out")
        cmd = [bin_path, "-m", model_path, "-f", chunk_wav, "-oj", "-ml", "1", "-of", out_prefix]
        if source_lang and source_lang != "auto":
            cmd.extend(["-l", source_lang])
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        jpath = f"{out_prefix}.json"
        if not os.path.exists(jpath):
            raise RuntimeError("whisper.cpp did not emit JSON output.")
        data = json.load(open(jpath, encoding="utf-8"))
        words = []
        for item in data.get("transcription", []):
            off = item.get("offsets", {})
            txt = (item.get("text") or "").strip()
            if not txt:
                continue
            s = float(off.get("from", 0)) / 1000.0
            e = max(s + 0.05, float(off.get("to", 0)) / 1000.0)
            parts = txt.split()
            span = (e - s) / max(1, len(parts))
            for i, w in enumerate(parts):
                words.append({"word": f" {w}" if words else w, "start": s + i * span, "end": s + (i + 1) * span})
        det = (data.get("result", {}).get("language") or source_lang or "en").lower()
        return words, det


def transcribe_openai_stt(chunk_wav):
    import urllib.request
    import uuid
    base = (os.environ.get("OPENAI_STT_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
    api_key = (os.environ.get("OPENAI_STT_API_KEY") or os.environ.get("OPENAI_API_KEY") or "").strip()
    stt_model = os.environ.get("WHISPER_MODEL") or "whisper-1"
    if "mlx-community" in stt_model:
        stt_model = "whisper-1"
    boundary = f"----subdrop-{uuid.uuid4().hex}"
    fields = [("model", stt_model), ("response_format", "verbose_json"), ("timestamp_granularities[]", "word")]
    if source_lang and source_lang != "auto":
        fields.append(("language", source_lang))
    body = bytearray()
    for name, val in fields:
        body.extend(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{val}\r\n'.encode("utf-8"))
    with open(chunk_wav, "rb") as f:
        wav_bytes = f.read()
    body.extend(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode("utf-8"))
    body.extend(wav_bytes)
    body.extend(f"\r\n--{boundary}--\r\n".encode("utf-8"))
    headers = {"Content-Type": f"multipart/form-data; boundary={boundary}"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(f"{base}/audio/transcriptions", data=bytes(body), headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    det = (data.get("language") or source_lang or "en").lower()
    raw_words = data.get("words") or []
    words = [
        {"word": (f" {w['word'].strip()}" if i else w["word"].strip()), "start": float(w.get("start", 0.0)), "end": float(w.get("end", 0.0))}
        for i, w in enumerate(raw_words)
        if (w.get("word") or "").strip()
    ]
    return words, det


def transcribe_mock():
    if source_lang == "ko":
        sample_words = [
            ("오늘은", 0.4, 0.9), ("우주", 0.9, 1.3), ("기지와", 1.3, 1.8), ("태양광", 1.8, 2.4),
            ("냉각", 2.4, 2.8), ("시스템을", 2.8, 3.5), ("쉽게", 3.5, 4.0), ("알아봅니다.", 4.0, 4.8),
            ("다음", 5.5, 5.9), ("단계에서는", 5.9, 6.6), ("실제", 6.6, 7.0), ("궤도", 7.0, 7.4),
            ("실험을", 7.4, 8.0), ("진행합니다.", 8.0, 8.9),
        ]
        return [{"word": f" {w}" if i else w, "start": s, "end": e} for i, (w, s, e) in enumerate(sample_words)], "ko"
    sample_words = [
        ("This", 0.9, 1.15), ("is", 1.15, 1.3), ("the", 1.3, 1.45), ("moment", 1.45, 1.85),
        ("where", 1.85, 2.15), ("we", 2.15, 2.3), ("should", 2.3, 2.6), ("all", 2.6, 2.85),
        ("start", 2.85, 3.2), ("believing", 3.2, 3.65), ("again.", 3.65, 4.1),
        ("America", 5.3, 5.75), ("is", 5.75, 5.95), ("returning", 5.95, 6.45), ("to", 6.45, 6.6),
        ("the", 6.6, 6.8), ("Moon", 6.8, 7.15), ("to", 7.15, 7.35), ("build", 7.35, 7.7),
        ("a", 7.7, 7.85), ("Moon", 7.85, 8.2), ("Base.", 8.2, 8.65),
    ]
    return [{"word": f" {w}" if i else w, "start": s, "end": e} for i, (w, s, e) in enumerate(sample_words)], "en"


def run_chunk(chosen, chunk_wav):
    if chosen == "mock":
        return transcribe_mock()
    if chosen in ("whisper-cpp", "whisper.cpp"):
        return transcribe_whisper_cpp(chunk_wav)
    if chosen in ("openai-stt", "openai"):
        return transcribe_openai_stt(chunk_wav)
    if chosen == "mlx":
        try:
            return transcribe_mlx(chunk_wav)
        except Exception as mlx_err:
            try:
                return transcribe_faster_whisper(chunk_wav)
            except Exception as fw_err:
                raise RuntimeError(
                    f"Whisper unavailable (mlx: {mlx_err}; faster-whisper: {fw_err}). "
                    "Install mlx-whisper (Apple Silicon) or faster-whisper (Linux/CPU), or use whisper.cpp via WHISPER_CPP_BIN."
                )
    return transcribe_faster_whisper(chunk_wav)


detected_lang = source_lang if source_lang != "auto" else "en"
chunks_count = 1
audio_dur = 0.0

if os.path.exists(words_file):
    words = json.load(open(words_file, encoding="utf-8"))
    if os.path.exists(whisper_meta_file):
        wm = json.load(open(whisper_meta_file, encoding="utf-8"))
        detected_lang = wm.get("language", detected_lang)
        chunks_count = wm.get("chunks", 1)
        audio_dur = wm.get("durationSec", 0.0)
else:
    chosen = choose_provider()
    if chosen == "mock":
        words, detected_lang = transcribe_mock()
    else:
        audio_dur = wav_duration(wav)
        if audio_dur > chunk_seconds * 1.15:
            chunks_dir = os.path.join(work_dir, ".chunks")
            parts = split_wav_chunks(wav, chunk_seconds, chunks_dir)
            chunks_count = len(parts)
            words = []
            langs = []
            for idx, offset_sec, chunk_wav in parts:
                c_json = os.path.join(chunks_dir, f"chunk_{idx:04d}.json")
                if os.path.exists(c_json):
                    cdata = json.load(open(c_json, encoding="utf-8"))
                    c_words, c_lang = cdata["words"], cdata["language"]
                else:
                    c_words, c_lang = run_chunk(chosen, chunk_wav)
                    json.dump({"words": c_words, "language": c_lang}, open(c_json, "w", encoding="utf-8"), ensure_ascii=False)
                langs.append(c_lang)
                for w in c_words:
                    words.append({
                        "word": w["word"],
                        "start": round(float(w["start"]) + offset_sec, 3),
                        "end": round(float(w["end"]) + offset_sec, 3),
                    })
                print(f"CHUNK {idx + 1}/{len(parts)}", flush=True)
            detected_lang = source_lang if source_lang != "auto" else (langs[0] if langs else "en")
            shutil.rmtree(chunks_dir, ignore_errors=True)
        else:
            words, detected_lang = run_chunk(chosen, wav)
    json.dump(words, open(words_file, "w", encoding="utf-8"), ensure_ascii=False)
    json.dump({"language": detected_lang, "chunks": chunks_count, "durationSec": round(audio_dur, 2), "provider": chosen}, open(whisper_meta_file, "w", encoding="utf-8"), ensure_ascii=False)

GAP, LONG = 0.75, 6.2
sents, cur = [], []
dur = lambda ws: ws[-1]["end"] - ws[0]["start"]

DANGLING_EN = {"a", "an", "the", "to", "of", "in", "on", "at", "for", "with", "by", "from", "and", "or", "but", "as", "that", "which"}


def is_dangling(word_text):
    raw = (word_text or "").strip()
    if not raw or re.search(r"[.?!。？！,;]$", raw):
        return False
    low = re.sub(r"^[\W_]+|[\W_]+$", "", raw).lower()
    return low in DANGLING_EN


def flush():
    if cur:
        txt = "".join(w["word"] for w in cur).strip()
        txt = re.sub(r"\s+", " ", txt)
        if txt:
            sents.append({
                "start": round(cur[0]["start"], 2),
                "end": round(max(cur[0]["start"] + 0.25, cur[-1]["end"]), 2),
                "en": txt,
                "text": txt,
                "lang": detected_lang,
                "w": [[w["word"].strip(), round(w["start"], 2), round(w["end"], 2)] for w in cur],
            })
        cur.clear()


for w in words:
    w_txt = w["word"].strip()
    if not w_txt:
        continue
    if cur:
        pause = w["start"] - cur[-1]["end"]
        # Always split cleanly on long pauses, or shorter pauses after non-dangling word / >4.2s span
        if pause > 1.6 or (not is_dangling(cur[-1]["word"]) and (pause > GAP or (dur(cur) > 4.2 and pause > 0.32))):
            flush()
    cur.append(w)
    # Break immediately on sentence punctuation so Whisper never packs 2-3 sentences into one cue
    if re.search(r"[.?!。？！][\"'”’)\]]*$", w_txt):
        flush()
    elif not is_dangling(w_txt) and re.search(r"[,，、;]$", w_txt) and (dur(cur) > 4.0 or len(cur) >= 10):
        flush()
    elif len(cur) >= 20 or (not is_dangling(w_txt) and (dur(cur) > LONG or len(cur) >= 16)):
        flush()
flush()

json.dump(sents, open(out, "w", encoding="utf-8"), ensure_ascii=False)
print(json.dumps({"sentences": len(sents), "language": detected_lang, "chunks": chunks_count}))
