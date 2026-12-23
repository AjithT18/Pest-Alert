import json
import os
from io import BytesIO

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from google import genai
from google.genai import types
from PIL import Image, UnidentifiedImageError

load_dotenv()

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024  # 8 MB
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
MODEL_NAME = os.getenv("GEMINI_MODEL", "gemini-3.8-flash")

PROMPT = """
You are an agricultural pest identification and plant health assistant.
Carefully analyze the supplied photograph. Identify a pest only when the
visible evidence supports it. Separate what is directly visible from possible
causes or diseases. Never invent a pest, scientific name, disease, or certainty.
If no pest can be identified, set identified to false, use "Uncertain
identification" for pest_name, explain what is unclear, and recommend a clearer
close-up photo or help from a local agricultural expert.

Return ONLY valid JSON with exactly these fields:
{
  "identified": boolean,
  "pest_name": string,
  "scientific_name": string,
  "confidence": string,
  "description": string,
  "damage_or_disease": string,
  "symptoms": [string],
  "affected_parts": [string],
  "precautions": [string],
  "organic_control": [string],
  "agricultural_control": [string],
  "chemical_control": [string],
  "risk_level": "Low" | "Medium" | "High",
  "risk_explanation": string,
  "visual_observations": [string]
}

Guidance:
- "confidence" must be a plain-language estimate (for example, "Low —
  the image is blurry") and must not imply calibrated statistical certainty.
- Risk is a preliminary estimate based only on visible evidence. If no pest
  is identified, use Low and explain that risk cannot be determined.
- Disease/damage must be described as possible or commonly associated unless
  it is directly visible. Do not claim a pest always causes a disease.
- Give practical, crop-aware advice where the crop can be recognized; otherwise
  state that crop-specific guidance is needed.
- Prefer monitoring, sanitation, physical removal, barriers, biological control,
  and locally approved integrated pest management.
- Only mention chemical options when appropriate. Do not prescribe a dosage.
  Tell users to follow the locally registered product label, crop approval,
  protective equipment, pre-harvest interval, and local agricultural guidance.
- Use short, understandable sentences. If uncertain, say so clearly.
"""

def error(message, status):
    return jsonify({"error": message}), status

def analyze_with_gemini(image_bytes, mime_type):
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("Gemini API key is not configured. Add GEMINI_API_KEY to your .env file.")

    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=MODEL_NAME,
        contents=[
            PROMPT,
            types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.2,
        ),
    )
    if not response.text:
        raise ValueError("Gemini returned an empty response. Please try another image.")
    return json.loads(response.text)

def normalize_result(data):
    """Validate and normalize model output before returning it to the browser."""
    if not isinstance(data, dict):
        raise ValueError("The AI response was not a JSON object.")

    def clean_text(value, fallback="Not available"):
        return value.strip() if isinstance(value, str) and value.strip() else fallback

    def clean_list(value):
        if not isinstance(value, list):
            return []
        return [item.strip() for item in value if isinstance(item, str) and item.strip()]

    identified = data.get("identified") is True
    risk = data.get("risk_level")
    if risk not in {"Low", "Medium", "High"}:
        risk = "Low"

    return {
        "identified": identified,
        "pest_name": clean_text(data.get("pest_name"), "Uncertain identification"),
        "scientific_name": clean_text(data.get("scientific_name")),
        "confidence": clean_text(data.get("confidence"), "Uncertain"),
        "description": clean_text(data.get("description")),
        "damage_or_disease": clean_text(data.get("damage_or_disease")),
        "symptoms": clean_list(data.get("symptoms")),
        "affected_parts": clean_list(data.get("affected_parts")),
        "precautions": clean_list(data.get("precautions")),
        "organic_control": clean_list(data.get("organic_control")),
        "agricultural_control": clean_list(data.get("agricultural_control")),
        "chemical_control": clean_list(data.get("chemical_control")),
        "risk_level": risk if identified else "Low",
        "risk_explanation": clean_text(data.get("risk_explanation")),
        "visual_observations": clean_list(data.get("visual_observations")),
        "disclaimer": "AI-generated preliminary assessment only. It is not a confirmed agricultural diagnosis. Verify important decisions with a local agricultural extension officer or qualified expert."
    }

@app.get("/")
def home():
    return render_template("index.html")

@app.post("/analyze")
def analyze():
    uploaded = request.files.get("image")
    if not uploaded or not uploaded.filename:
        return error("Please choose an image before starting the analysis.", 400)

    # Check the real image contents rather than trusting the filename or browser MIME type.
    image_bytes = uploaded.read()
    if not image_bytes:
        return error("The selected file is empty. Please choose another image.", 400)
    if len(image_bytes) > 8 * 1024 * 1024:
        return error("Image is too large. The maximum file size is 8 MB.", 413)

    try:
        image = Image.open(BytesIO(image_bytes))
        image_format = image.format
        image.verify()
        if image_format not in ALLOWED_FORMATS:
            return error("Unsupported image. Please use JPG, JPEG, PNG, or WEBP.", 400)
        mime_type = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}[image_format]
    except (UnidentifiedImageError, OSError, ValueError):
        return error("The uploaded file is not a valid supported image.", 400)

    try:
        result = normalize_result(analyze_with_gemini(image_bytes, mime_type))
        return jsonify(result)
    except json.JSONDecodeError:
        app.logger.exception("Gemini returned invalid JSON")
        return error("The AI returned an unreadable result. Please try again.", 502)
    except RuntimeError as exc:
        return error(str(exc), 503)
    except Exception:
        app.logger.exception("Pest analysis failed")
        return error("Pest analysis failed. Check your API key and internet connection, then try again.", 502)

@app.errorhandler(413)
def too_large(_):
    return error("Image is too large. The maximum file size is 8 MB.", 413)

if __name__ == "__main__":
    app.run(debug=True)
