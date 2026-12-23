const imageInput = document.getElementById("imageInput");
const dropZone = document.getElementById("dropZone");
const browseButton = document.getElementById("browseButton");
const previewPanel = document.getElementById("previewPanel");
const imagePreview = document.getElementById("imagePreview");
const fileName = document.getElementById("fileName");
const analyzeButton = document.getElementById("analyzeButton");
const removeButton = document.getElementById("removeButton");
const loadingState = document.getElementById("loadingState");
const errorMessage = document.getElementById("errorMessage");
const resultsSection = document.getElementById("resultsSection");
const cameraModal = document.getElementById("cameraModal");
const cameraVideo = document.getElementById("cameraVideo");
let selectedFile = null;
let previewUrl = null;
let cameraStream = null;

const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
const maxBytes = 8 * 1024 * 1024;

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.classList.remove("hidden");
}
function clearError() {
  errorMessage.textContent = "";
  errorMessage.classList.add("hidden");
}
function stopCamera() {
  if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
  cameraStream = null;
  cameraVideo.srcObject = null;
  cameraModal.classList.add("hidden");
}
function setImage(file) {
  clearError();
  resultsSection.classList.add("hidden");
  if (!file) return;
  if (!allowedTypes.includes(file.type)) {
    showError("Unsupported file type. Please select a JPG, JPEG, PNG or WEBP image.");
    return;
  }
  if (file.size > maxBytes) {
    showError("Image is too large. Please choose an image smaller than 8 MB.");
    return;
  }
  selectedFile = file;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  imagePreview.src = previewUrl;
  fileName.textContent = `${file.name || "Camera capture"} · ${(file.size / 1024 / 1024).toFixed(2)} MB`;
  previewPanel.classList.remove("hidden");
  analyzeButton.disabled = false;
}
function clearSelection() {
  selectedFile = null;
  imageInput.value = "";
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  imagePreview.removeAttribute("src");
  previewPanel.classList.add("hidden");
  analyzeButton.disabled = true;
}
function addList(id, items, emptyText = "No specific information provided.") {
  const list = document.getElementById(id);
  list.replaceChildren();
  const values = items && items.length ? items : [emptyText];
  values.forEach(value => {
    const li = document.createElement("li");
    li.textContent = value;
    list.appendChild(li);
  });
}
function setText(id, value) {
  document.getElementById(id).textContent = value || "Not available";
}
function displayResults(data) {
  document.getElementById("resultImage").src = previewUrl;
  setText("pestName", data.pest_name);
  setText("scientificName", data.scientific_name);
  setText("pestDescription", data.description);
  setText("confidence", data.confidence);
  setText("riskExplanation", data.risk_explanation);
  setText("damage", data.damage_or_disease);
  setText("disclaimer", data.disclaimer);
  const risk = ["Low", "Medium", "High"].includes(data.risk_level) ? data.risk_level : "Low";
  const badge = document.getElementById("riskBadge");
  badge.textContent = `${risk.toUpperCase()} RISK`;
  badge.className = `risk-badge ${risk.toLowerCase()}`;
  addList("symptoms", data.symptoms);
  addList("affectedParts", data.affected_parts);
  addList("precautions", data.precautions);
  addList("organicControl", data.organic_control);
  addList("agriculturalControl", data.agricultural_control);
  addList("chemicalControl", data.chemical_control, "No chemical option suggested. Use integrated pest management and seek local advice.");
  addList("observations", data.visual_observations);
  if (!data.identified) {
    document.getElementById("pestName").textContent = "Uncertain identification";
  }
  resultsSection.classList.remove("hidden");
  resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

browseButton.addEventListener("click", () => imageInput.click());
dropZone.addEventListener("click", event => {
  if (event.target !== browseButton) imageInput.click();
});
dropZone.addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); imageInput.click(); }
});
imageInput.addEventListener("change", () => setImage(imageInput.files[0]));
["dragenter", "dragover"].forEach(name => dropZone.addEventListener(name, event => {
  event.preventDefault(); dropZone.classList.add("dragover");
}));
["dragleave", "drop"].forEach(name => dropZone.addEventListener(name, event => {
  event.preventDefault(); dropZone.classList.remove("dragover");
}));
dropZone.addEventListener("drop", event => {
  const file = event.dataTransfer.files[0];
  if (file) setImage(file);
});
removeButton.addEventListener("click", () => { clearSelection(); clearError(); });

analyzeButton.addEventListener("click", async () => {
  if (!selectedFile) return;
  clearError();
  resultsSection.classList.add("hidden");
  loadingState.classList.remove("hidden");
  analyzeButton.disabled = true;
  const formData = new FormData();
  formData.append("image", selectedFile);
  try {
    const response = await fetch("/analyze", { method: "POST", body: formData });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to analyze this image.");
    displayResults(data);
  } catch (error) {
    showError(error.message || "Something went wrong. Please try again.");
  } finally {
    loadingState.classList.add("hidden");
    analyzeButton.disabled = !selectedFile;
  }
});

document.getElementById("cameraButton").addEventListener("click", async () => {
  clearError();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showError("Camera access is not available in this browser. Use HTTPS or localhost, or upload an image instead.");
    return;
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    cameraVideo.srcObject = cameraStream;
    cameraModal.classList.remove("hidden");
  } catch (error) {
    showError("Could not access the camera. Check browser permissions or upload an image instead.");
  }
});
document.getElementById("captureButton").addEventListener("click", () => {
  if (!cameraVideo.videoWidth) {
    document.getElementById("cameraMessage").textContent = "Camera is still starting. Please wait a moment.";
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = cameraVideo.videoWidth;
  canvas.height = cameraVideo.videoHeight;
  canvas.getContext("2d").drawImage(cameraVideo, 0, 0);
  canvas.toBlob(blob => {
    if (!blob) { showError("Could not capture the photo. Please try again."); return; }
    setImage(new File([blob], `pest-photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
    stopCamera();
  }, "image/jpeg", 0.92);
});
document.getElementById("closeCamera").addEventListener("click", stopCamera);
cameraModal.addEventListener("click", event => { if (event.target === cameraModal) stopCamera(); });
document.getElementById("anotherButton").addEventListener("click", () => {
  resultsSection.classList.add("hidden");
  clearSelection();
  clearError();
  document.getElementById("analyzer").scrollIntoView({ behavior: "smooth" });
});
window.addEventListener("beforeunload", () => {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
});
