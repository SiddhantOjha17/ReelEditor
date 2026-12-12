#!/usr/bin/env python3
"""Subject matte for text-behind-subject: runs the Robust Video Matting ONNX model over a video and writes the alpha
matte as a grayscale video (white = person, black = background), plus a small JSON of measurements.

This file is this project's own code. It does NOT contain Robust Video Matting (Lin et al., GPL-3.0) or its model:
the model file is downloaded by `matte-subject.mjs --setup` from the official release onto the user's machine, and
this script only feeds it frames. Needs: python 3.10-3.13, onnxruntime, numpy, and ffmpeg on PATH.

  rvm_runner.py --model M.onnx --input in.mp4 --output matte.mp4 --report matte.json
                [--ratio 0.5] [--lo 0.04 --hi 0.96] [--max-seconds 0]

Recurrent: the model carries state from frame to frame, which is what keeps the matte steady in time. A cut or a jump in
the picture should start a new run (pass a clip, not a whole edit).
"""
import argparse, json, subprocess, sys
import numpy as np
import onnxruntime as ort


def probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
         "-of", "json", path], capture_output=True, text=True, check=True).stdout
    s = json.loads(out)["streams"][0]
    n, d = s["r_frame_rate"].split("/")
    return int(s["width"]), int(s["height"]), float(n) / float(d or 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--input", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--report", default=None)
    ap.add_argument("--ratio", type=float, default=0.0, help="downsample ratio; 0 = pick so the longer side is about 512 px")
    ap.add_argument("--lo", type=float, default=0.0, help="alpha at or below this becomes 0 (removes faint halos)")
    ap.add_argument("--hi", type=float, default=1.0, help="alpha at or above this becomes 1 (fills thin holes)")
    ap.add_argument("--max-seconds", type=float, default=0.0)
    a = ap.parse_args()

    w, h, fps = probe(a.input)
    # ONNX Runtime picks the best provider it has (CoreML / CUDA / CPU); keep CPU as the fallback.
    avail = ort.get_available_providers()
    prov = [p for p in ("CoreMLExecutionProvider", "CUDAExecutionProvider") if p in avail] + ["CPUExecutionProvider"]
    try:
        sess = ort.InferenceSession(a.model, providers=prov)
    except Exception:
        sess = ort.InferenceSession(a.model, providers=["CPUExecutionProvider"])
        prov = ["CPUExecutionProvider"]
    ratio = a.ratio or min(1.0, 512.0 / max(w, h))
    ratio_t = np.array([ratio], dtype=np.float32)
    states = [np.zeros((1, 1, 1, 1), dtype=np.float32) for _ in range(4)]

    rd_cmd = ["ffmpeg", "-nostdin", "-v", "error", "-i", a.input]
    if a.max_seconds > 0:
        rd_cmd += ["-t", str(a.max_seconds)]
    rd_cmd += ["-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    rd = subprocess.Popen(rd_cmd, stdout=subprocess.PIPE)
    wr = subprocess.Popen(
        ["ffmpeg", "-nostdin", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}", "-r", f"{fps}",
         "-i", "-", "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv420p", "-color_range", "pc", a.output],
        stdin=subprocess.PIPE)

    size = w * h * 3
    n = 0
    areas, flick, soft = [], [], []
    prev = None
    while True:
        buf = rd.stdout.read(size)
        if len(buf) < size:
            break
        frame = np.frombuffer(buf, dtype=np.uint8).reshape(h, w, 3)
        src = (frame.astype(np.float32) / 255.0).transpose(2, 0, 1)[None]
        outs = sess.run(None, {"src": src, "r1i": states[0], "r2i": states[1], "r3i": states[2], "r4i": states[3],
                               "downsample_ratio": ratio_t})
        pha = outs[1][0, 0]
        states = list(outs[2:6])
        if a.lo > 0 or a.hi < 1:
            pha = np.clip((pha - a.lo) / max(a.hi - a.lo, 1e-6), 0.0, 1.0)
        areas.append(float(pha.mean()))
        soft.append(float(((pha > 0.1) & (pha < 0.9)).mean()))
        if prev is not None:
            flick.append(float(np.abs(pha - prev).mean()))
        prev = pha
        wr.stdin.write((pha * 255.0 + 0.5).astype(np.uint8).tobytes())
        n += 1
    wr.stdin.close()
    rd.stdout.close()
    wr.wait()
    rd.wait()
    if n == 0:
        print("no frames read from the input", file=sys.stderr)
        sys.exit(2)
    rep = {
        "frames": n, "width": w, "height": h, "fps": round(fps, 3), "downsample_ratio": round(ratio, 3),
        "providers": prov, "alpha_clip": [a.lo, a.hi],
        "subject_area_share_mean": round(float(np.mean(areas)), 4),
        "subject_area_share_min": round(float(np.min(areas)), 4),
        "subject_area_share_max": round(float(np.max(areas)), 4),
        "soft_edge_share_mean": round(float(np.mean(soft)), 4),
        "frame_to_frame_change_mean": round(float(np.mean(flick)), 5) if flick else 0.0,
        "frame_to_frame_change_max": round(float(np.max(flick)), 5) if flick else 0.0,
    }
    if a.report:
        with open(a.report, "w") as f:
            json.dump(rep, f, indent=2)
    print(json.dumps(rep))


if __name__ == "__main__":
    main()
