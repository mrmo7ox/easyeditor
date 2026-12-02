export const LAYER_EFFECTS = [
  {
    id: "drop-shadow",
    name: "Drop Shadow",
    category: "Stylize",
    controls: [
      { id: "color", label: "Shadow Color", type: "color", default: "#000000" },
      { id: "opacity", label: "Opacity (%)", type: "number", min: 0, max: 100, default: 75 },
      { id: "angle", label: "Angle (°)", type: "number", min: 0, max: 360, default: 135 },
      { id: "distance", label: "Distance (px)", type: "number", min: 0, max: 200, default: 15 },
      { id: "blur", label: "Softness / Blur (px)", type: "number", min: 0, max: 100, default: 10 }
    ]
  },
  {
    id: "outer-glow",
    name: "Outer Glow",
    category: "Stylize",
    controls: [
      { id: "color", label: "Glow Color", type: "color", default: "#00ffff" },
      { id: "intensity", label: "Intensity (%)", type: "number", min: 0, max: 100, default: 80 },
      { id: "radius", label: "Glow Radius (px)", type: "number", min: 0, max: 150, default: 25 },
      { id: "threshold", label: "Threshold (%)", type: "number", min: 0, max: 100, default: 10 }
    ]
  },
  {
    id: "stroke-border",
    name: "Stroke / Border",
    category: "Stylize",
    controls: [
      { id: "color", label: "Border Color", type: "color", default: "#ffffff" },
      { id: "size", label: "Border Size (px)", type: "number", min: 1, max: 50, default: 5 },
      { id: "opacity", label: "Opacity (%)", type: "number", min: 0, max: 100, default: 100 }
    ]
  },
  {
    id: "vignette",
    name: "Vignette",
    category: "Stylize",
    controls: [
      { id: "amount", label: "Amount (%)", type: "number", min: 0, max: 100, default: 50 },
      { id: "midpoint", label: "Midpoint (%)", type: "number", min: 0, max: 100, default: 50 },
      { id: "feather", label: "Feather (px)", type: "number", min: 0, max: 200, default: 80 }
    ]
  },
  {
    id: "glitch-rgb",
    name: "Glitch & RGB Shift",
    category: "Stylize",
    controls: [
      { id: "offset", label: "RGB Split (px)", type: "number", min: 0, max: 50, default: 12 },
      { id: "frequency", label: "Glitch Speed", type: "number", min: 0, max: 20, default: 8 },
      { id: "sliceNoise", label: "Slice Distortion (%)", type: "number", min: 0, max: 100, default: 30 }
    ]
  },
  {
    id: "chromatic-aberration",
    name: "Chromatic Aberration",
    category: "Stylize",
    controls: [
      { id: "redShiftX", label: "Red Shift X (px)", type: "number", min: -50, max: 50, default: 5 },
      { id: "redShiftY", label: "Red Shift Y (px)", type: "number", min: -50, max: 50, default: 0 },
      { id: "blueShiftX", label: "Blue Shift X (px)", type: "number", min: -50, max: 50, default: -5 },
      { id: "blueShiftY", label: "Blue Shift Y (px)", type: "number", min: -50, max: 50, default: 0 }
    ]
  },
  {
    id: "crt-scanlines",
    name: "CRT Scanlines & Retro TV",
    category: "Stylize",
    controls: [
      { id: "density", label: "Line Density", type: "number", min: 2, max: 20, default: 6 },
      { id: "opacity", label: "Line Opacity (%)", type: "number", min: 0, max: 100, default: 40 },
      { id: "noise", label: "TV Static Noise (%)", type: "number", min: 0, max: 100, default: 15 }
    ]
  },

  {
    id: "mask-cutout",
    name: "Mask Effect (Keyframeable)",
    category: "Keying & Matting",
    controls: [
      { id: "shape", label: "Mask Shape (0:Rect, 1:Ellipse)", type: "number", min: 0, max: 1, default: 0 },
      { id: "x", label: "Mask Position X (px)", type: "number", min: -2000, max: 2000, default: 0 },
      { id: "y", label: "Mask Position Y (px)", type: "number", min: -2000, max: 2000, default: 0 },
      { id: "width", label: "Mask Width (px)", type: "number", min: 0, max: 4000, default: 400 },
      { id: "height", label: "Mask Height (px)", type: "number", min: 0, max: 4000, default: 300 },
      { id: "expansion", label: "Mask Expansion (%)", type: "number", min: 0, max: 300, default: 100 },
      { id: "opacity", label: "Mask Opacity (%)", type: "number", min: 0, max: 100, default: 100 },
      { id: "invert", label: "Invert Mask (0:No, 1:Yes)", type: "number", min: 0, max: 1, default: 0 }
    ]
  },
  {
    id: "chroma-key",
    name: "Chroma Key / Green Screen Remover",
    category: "Keying & Matting",
    controls: [
      { id: "keyColor", label: "Key Color", type: "color", default: "#00ff00" },
      { id: "tolerance", label: "Similarity / Tolerance", type: "number", min: 0, max: 100, default: 35 },
      { id: "smoothness", label: "Edge Smoothness", type: "number", min: 0, max: 50, default: 15 },
      { id: "spill", label: "Spill Suppression (%)", type: "number", min: 0, max: 100, default: 60 },
      { id: "choke", label: "Matte Choke (px)", type: "number", min: -20, max: 20, default: 0 },
      { id: "viewMatte", label: "View Matte", type: "checkbox", default: 0 }
    ]
  },

  {
    id: "gaussian-blur",
    name: "Gaussian Blur",
    category: "Blur & Sharpen",
    controls: [
      { id: "radius", label: "Blur Radius (px)", type: "number", min: 0, max: 100, default: 15 }
    ]
  },
  {
    id: "directional-blur",
    name: "Directional Motion Blur",
    category: "Blur & Sharpen",
    controls: [
      { id: "angle", label: "Blur Angle (°)", type: "number", min: 0, max: 360, default: 0 },
      { id: "length", label: "Blur Length (px)", type: "number", min: 0, max: 100, default: 20 }
    ]
  },
  {
    id: "box-blur",
    name: "Box Blur",
    category: "Blur & Sharpen",
    controls: [
      { id: "blurX", label: "Horizontal Blur (px)", type: "number", min: 0, max: 100, default: 10 },
      { id: "blurY", label: "Vertical Blur (px)", type: "number", min: 0, max: 100, default: 10 }
    ]
  },
  {
    id: "sharpen",
    name: "Sharpen",
    category: "Blur & Sharpen",
    controls: [
      { id: "amount", label: "Sharpen Amount (%)", type: "number", min: 0, max: 200, default: 50 }
    ]
  },

  {
    id: "brightness-contrast",
    name: "Brightness & Contrast",
    category: "Color Correction",
    controls: [
      { id: "brightness", label: "Brightness", type: "number", min: -100, max: 100, default: 0 },
      { id: "contrast", label: "Contrast", type: "number", min: -100, max: 100, default: 0 }
    ]
  },
  {
    id: "hue-saturation",
    name: "Hue / Saturation & Lightness",
    category: "Color Correction",
    controls: [
      { id: "hue", label: "Hue Shift (°)", type: "number", min: -180, max: 180, default: 0 },
      { id: "saturation", label: "Saturation (%)", type: "number", min: -100, max: 100, default: 0 },
      { id: "lightness", label: "Lightness (%)", type: "number", min: -100, max: 100, default: 0 }
    ]
  },
  {
    id: "color-tint",
    name: "Color Tint / Balance",
    category: "Color Correction",
    controls: [
      { id: "blackTint", label: "Map Black To", type: "color", default: "#000000" },
      { id: "whiteTint", label: "Map White To", type: "color", default: "#ffffff" },
      { id: "amount", label: "Tint Amount (%)", type: "number", min: 0, max: 100, default: 100 }
    ]
  },
  {
    id: "color-overlay",
    name: "Solid Color Overlay",
    category: "Color Correction",
    controls: [
      { id: "color", label: "Overlay Color", type: "color", default: "#ff0055" },
      { id: "opacity", label: "Opacity (%)", type: "number", min: 0, max: 100, default: 50 }
    ]
  },
  {
    id: "gradient-map",
    name: "Gradient Map Colorize",
    category: "Color Correction",
    controls: [
      { id: "startColor", label: "Shadow Color", type: "color", default: "#0f0c29" },
      { id: "endColor", label: "Highlight Color", type: "color", default: "#24243e" },
      { id: "amount", label: "Mix Amount (%)", type: "number", min: 0, max: 100, default: 80 }
    ]
  },
  {
    id: "sepia",
    name: "Sepia / Retro Filter",
    category: "Color Correction",
    controls: [
      { id: "amount", label: "Sepia Amount (%)", type: "number", min: 0, max: 100, default: 80 }
    ]
  },
  {
    id: "invert-colors",
    name: "Invert Colors",
    category: "Color Correction",
    controls: [
      { id: "amount", label: "Invert Amount (%)", type: "number", min: 0, max: 100, default: 100 }
    ]
  },
  {
    id: "threshold",
    name: "Threshold (High Contrast)",
    category: "Color Correction",
    controls: [
      { id: "cutoff", label: "Threshold Level", type: "number", min: 0, max: 255, default: 128 }
    ]
  },
  {
    id: "posterize",
    name: "Posterize",
    category: "Color Correction",
    controls: [
      { id: "levels", label: "Color Levels", type: "number", min: 2, max: 32, default: 6 }
    ]
  },

  {
    id: "pixelate",
    name: "Pixelate / Mosaic",
    category: "Transform & Distort",
    controls: [
      { id: "blockSize", label: "Block Size (px)", type: "number", min: 2, max: 100, default: 12 }
    ]
  },
  {
    id: "noise-grain",
    name: "Noise & Film Grain",
    category: "Transform & Distort",
    controls: [
      { id: "amount", label: "Noise Amount (%)", type: "number", min: 0, max: 100, default: 25 },
      { id: "monochrome", label: "Monochrome Grain", type: "number", min: 0, max: 1, default: 1 }
    ]
  },
  {
    id: "mirror-flip",
    name: "Mirror / Flip",
    category: "Transform & Distort",
    controls: [
      { id: "flipH", label: "Flip Horizontal", type: "number", min: 0, max: 1, default: 1 },
      { id: "flipV", label: "Flip Vertical", type: "number", min: 0, max: 1, default: 0 }
    ]
  },
  {
    id: "emboss",
    name: "Emboss Filter",
    category: "Transform & Distort",
    controls: [
      { id: "depth", label: "Relief Depth", type: "number", min: 1, max: 10, default: 3 }
    ]
  },
  {
    id: "denoise",
    name: "Denoise (Temporal)",
    category: "Blur & Sharpen",
    controls: [
      { id: "strength", label: "Denoise Strength (%)", type: "number", min: 0, max: 100, default: 30 }
    ]
  },

  {
    id: "radial-blur",
    name: "Radial Blur (Zoom / Spin)",
    category: "Blur & Sharpen",
    controls: [
      { id: "type", label: "Type", type: "select", options: ["zoom", "spin"], default: "zoom" },
      { id: "amount", label: "Amount", type: "number", min: 0, max: 100, default: 30 },
      { id: "centerX", label: "Center X Offset (px)", type: "number", min: -4000, max: 4000, default: 0 },
      { id: "centerY", label: "Center Y Offset (px)", type: "number", min: -4000, max: 4000, default: 0 }
    ]
  },
  {
    id: "turbulent-displace",
    name: "Turbulent Displace",
    category: "Transform & Distort",
    controls: [
      { id: "amount", label: "Amount (px)", type: "number", min: -200, max: 200, default: 20 },
      { id: "size", label: "Size (px)", type: "number", min: 4, max: 2000, default: 120 },
      { id: "evolutionSpeed", label: "Evolution Speed", type: "number", min: 0, max: 20, default: 1 },
      { id: "seed", label: "Random Seed", type: "number", min: 0, max: 9999, default: 1 }
    ]
  },
  {
    id: "shake",
    name: "Shake (Wiggle)",
    category: "Transform & Distort",
    controls: [
      { id: "amount", label: "Position Amount (px)", type: "number", min: 0, max: 1000, default: 30 },
      { id: "rotation", label: "Rotation Amount (deg)", type: "number", min: 0, max: 180, default: 3 },
      { id: "zoom", label: "Zoom Amount (%)", type: "number", min: 0, max: 100, default: 0 },
      { id: "frequency", label: "Frequency (per sec)", type: "number", min: 0, max: 60, default: 8 },
      { id: "seed", label: "Random Seed", type: "number", min: 0, max: 9999, default: 1 }
    ]
  },
  {
    id: "light-leak",
    name: "Light Leak / Flash",
    category: "Generate",
    controls: [
      { id: "color", label: "Color", type: "color", default: "#ff5a1f" },
      { id: "color2", label: "Second Color", type: "color", default: "#fff1c2" },
      { id: "intensity", label: "Intensity (%)", type: "number", min: 0, max: 100, default: 70 },
      { id: "size", label: "Size (%)", type: "number", min: 5, max: 200, default: 60 },
      { id: "speed", label: "Drift Speed", type: "number", min: 0, max: 20, default: 1 },
      { id: "seed", label: "Random Seed", type: "number", min: 0, max: 9999, default: 1 }
    ]
  },
  {
    id: "particles",
    name: "Particles",
    category: "Generate",
    controls: [
      { id: "mode", label: "Emitter", type: "select", options: ["drift", "burst", "rain"], default: "drift" },
      { id: "shape", label: "Shape", type: "select", options: ["dot", "square", "streak", "file"], default: "dot" },
      { id: "count", label: "Count", type: "number", min: 0, max: 2000, default: 150 },
      { id: "size", label: "Size (px)", type: "number", min: 0, max: 400, default: 8 },
      { id: "sizeVariation", label: "Size Variation (%)", type: "number", min: 0, max: 100, default: 60 },
      { id: "speed", label: "Speed (px/s)", type: "number", min: 0, max: 5000, default: 40 },
      { id: "gravity", label: "Gravity (px/s2)", type: "number", min: -5000, max: 5000, default: 0 },
      { id: "spin", label: "Spin (deg/s)", type: "number", min: 0, max: 3600, default: 90 },
      { id: "tumble", label: "3D Tumble", type: "checkbox", default: 0 },
      { id: "depth", label: "Depth (%)", type: "number", min: 0, max: 100, default: 40 },
      { id: "color", label: "Color", type: "color", default: "#111111" },
      { id: "color2", label: "Second Color", type: "color", default: "#ff5a1f" },
      { id: "color2Mix", label: "Second Color Share (%)", type: "number", min: 0, max: 100, default: 30 },
      { id: "opacity", label: "Opacity (%)", type: "number", min: 0, max: 100, default: 100 },
      { id: "burstTime", label: "Burst Time (s)", type: "number", min: 0, max: 600, default: 0 },
      { id: "seed", label: "Random Seed", type: "number", min: 0, max: 9999, default: 1 },
      { id: "keepLayer", label: "Keep Layer Content", type: "checkbox", default: 0 },
      { id: "sources", label: "Source Layers (Shape: file)", type: "layers", default: "" },
      { id: "positionX", label: "Position X", type: "number", min: -20000, max: 20000, default: 0 },
      { id: "positionY", label: "Position Y", type: "number", min: -20000, max: 20000, default: 0 },
      { id: "positionZ", label: "Position Z", type: "number", min: -20000, max: 20000, default: 0 },
      { id: "rotationX", label: "Field Rotation X", type: "number", min: -3600, max: 3600, default: 0 },
      { id: "rotationY", label: "Field Rotation Y", type: "number", min: -3600, max: 3600, default: 0 },
      { id: "fieldDepth", label: "Z Depth (px)", type: "number", min: 0, max: 50000, default: 0 },
      { id: "loopDepth", label: "Loop Z (Fly-Through)", type: "checkbox", default: 0 },
      { id: "useCamera", label: "Use Comp Camera", type: "checkbox", default: 0 }
    ]
  },
  {
    id: "audio-reverb",
    name: "Reverb",
    category: "Audio",
    controls: [
      { id: "amount", label: "Reverb Amount (%)", type: "number", min: 0, max: 100, default: 50 }
    ]
  },
  {
    id: "audio-delay",
    name: "Delay / Echo",
    category: "Audio",
    controls: [
      { id: "time", label: "Delay Time (s)", type: "number", min: 0.05, max: 2.0, default: 0.5 },
      { id: "feedback", label: "Feedback (%)", type: "number", min: 0, max: 85, default: 30 },
      { id: "mix", label: "Dry/Wet Mix (%)", type: "number", min: 0, max: 100, default: 50 }
    ]
  },
  {
    id: "audio-eq",
    name: "EQ (3-Band)",
    category: "Audio",
    controls: [
      { id: "low", label: "Low Gain (dB)", type: "number", min: -20, max: 20, default: 0 },
      { id: "mid", label: "Mid Gain (dB)", type: "number", min: -20, max: 20, default: 0 },
      { id: "high", label: "High Gain (dB)", type: "number", min: -20, max: 20, default: 0 }
    ]
  },
  {
    id: "audio-lowpass",
    name: "Low-Pass Filter (Muffle)",
    category: "Audio",
    controls: [
      { id: "frequency", label: "Cutoff Frequency (Hz)", type: "number", min: 100, max: 20000, default: 3000 }
    ]
  },
  {
    id: "audio-highpass",
    name: "High-Pass Filter (Thin / Radio)",
    category: "Audio",
    controls: [
      { id: "frequency", label: "Cutoff Frequency (Hz)", type: "number", min: 20, max: 10000, default: 1000 }
    ]
  },
  {
    id: "audio-distortion",
    name: "Distortion / Overdrive",
    category: "Audio",
    controls: [
      { id: "drive", label: "Drive Amount", type: "number", min: 0, max: 200, default: 50 },
      { id: "mix", label: "Dry/Wet Mix (%)", type: "number", min: 0, max: 100, default: 50 }
    ]
  },
  {
    id: "audio-pan",
    name: "Stereo Panner",
    category: "Audio",
    controls: [
      { id: "pan", label: "Pan (L/R)", type: "number", min: -100, max: 100, default: 0 }
    ]
  },
  {
    id: "audio-noise-reduction",
    name: "Noise Reduction",
    category: "Audio",
    controls: [
      { id: "strength", label: "Reduction Strength (%)", type: "number", min: 0, max: 100, default: 50 }
    ]
  }
];

export default LAYER_EFFECTS;
