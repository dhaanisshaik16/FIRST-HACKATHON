"""Flask application server for Lost & Found Detective.

Serves the single-page web application and provides lightweight health/status
endpoints for Google Cloud Run deployment. Primary report and image data is
stored locally in the user's browser via IndexedDB.
"""

import os
from datetime import datetime, timezone
from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory, abort

BASE_DIR = Path(__file__).resolve().parent

ALLOWED_STATIC_FILES = {
    "index.html",
    "style.css",
    "script.js",
    "database.js",
    "matching.js",
    "agents.js",
    "assistant.js",
}

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024  # 5 MB request limit


@app.after_request
def add_security_headers(response):
    """Attach basic security headers without blocking inline SVG or local Canvas."""
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.route("/")
def serve_index():
    """Serve the main application HTML."""
    return send_from_directory(BASE_DIR, "index.html")


@app.route("/assets/<path:filename>")
def serve_assets(filename):
    """Serve files from the assets directory."""
    assets_dir = BASE_DIR / "assets"
    return send_from_directory(assets_dir, filename)


@app.route("/<path:filename>")
def serve_allowed_static(filename):
    """Serve only allowlisted frontend files so server files remain private."""
    if filename not in ALLOWED_STATIC_FILES:
        abort(404)
    return send_from_directory(BASE_DIR, filename)


@app.route("/health")
@app.route("/api/health")
def health_check():
    """Health check endpoint for Cloud Run readiness and monitoring."""
    return jsonify(
        {
            "status": "ok",
            "service": "lost-found-detective",
            "storage_mode": "browser-indexeddb",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    )


@app.route("/api/admin/status", methods=["GET"])
def admin_auth_status():
    """Report whether server-side ADMIN_PASSCODE protection is configured."""
    passcode_configured = bool(os.environ.get("ADMIN_PASSCODE", "").strip())
    return jsonify(
        {
            "passcode_required": passcode_configured,
            "mode": "env-passcode" if passcode_configured else "demo-reviewer",
        }
    )


@app.route("/api/admin/verify", methods=["POST"])
def verify_admin():
    """Validate an environment-configured admin passcode when set."""
    expected = os.environ.get("ADMIN_PASSCODE", "").strip()
    if not expected:
        return jsonify(
            {
                "authorized": True,
                "mode": "demo-reviewer",
                "message": "Demo reviewer mode enabled (set ADMIN_PASSCODE env var in production).",
            }
        )

    payload = request.get_json(silent=True) or {}
    provided = str(payload.get("passcode", "")).strip()
    if provided and provided == expected:
        return jsonify({"authorized": True, "mode": "env-passcode"})

    return jsonify({"authorized": False, "error": "Invalid administrator passcode."}), 401


@app.errorhandler(404)
def not_found(_error):
    """Return JSON for API 404s or a concise 404 message."""
    if request.path.startswith("/api/"):
        return jsonify({"error": "Endpoint not found"}), 404
    return "Resource not found", 404


@app.errorhandler(500)
def internal_error(_error):
    """Handle unexpected server errors gracefully."""
    return jsonify({"error": "Internal server error"}), 500


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8080))
    debug_mode = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=port, debug=debug_mode)
