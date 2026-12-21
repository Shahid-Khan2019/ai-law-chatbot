// Cloudflare serves this file as a static asset; set the deployed Render API URL here.
window.API_URL = (location.hostname === "localhost" || location.hostname === "127.0.0.1")
  ? "http://localhost:8000"
  : "https://ai-law-chatbot-fiuo.onrender.com";
