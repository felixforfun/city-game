/** Canvas sign/menu textures shared by business signs and menu cases. */

import * as THREE from "three";

const CATEGORY_TINT: Record<string, string> = {
  bakery: "#b06a2c",
  cafe: "#6b3f2a",
  restaurant: "#7a2f28",
  pub: "#5b3a21",
  fast_food: "#a14d1e",
  ice_cream: "#3d7f8c",
  books: "#3c5a73",
  clothes: "#5d4b7a",
  shoes: "#4c4a47",
  gift: "#8c4a63",
  supermarket: "#3c6b47",
  tea: "#4e6b45",
  jewelry: "#8a6a2d",
  photo: "#3f4a5a",
  bicycle: "#365e70",
  hairdresser: "#7a5664",
  antiques: "#6c5638",
  chemist: "#4d6e59",
};

export interface BoardColours {
  bg?: string;
  fg?: string;
  accent?: string;
  font?: "serif" | "sans";
}

export function signBoardTexture(
  name: string, category: string, style: string, colours: BoardColours = {},
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const dark = colours.fg ?? (style === "lit_box" ? "#181512" : "#3b2b1d");
  const paper = colours.bg ?? (style === "lit_box" ? "#f3ead6" : "#efe2c8");
  const accent = colours.accent ?? (colours.bg || colours.fg ? dark : (CATEGORY_TINT[category] ?? "#7a5a3a"));
  g.fillStyle = paper;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = dark;
  g.lineWidth = 12;
  g.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);
  g.fillStyle = accent;
  g.fillRect(16, 16, 14, canvas.height - 32);
  g.fillStyle = dark;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const family = colours.font === "sans"
    ? 'Arial, Helvetica, sans-serif'
    : 'Georgia, "Times New Roman", serif';
  let size = 62;
  do {
    g.font = `700 ${size}px ${family}`;
    size -= 2;
  } while (size > 26 && g.measureText(name).width > canvas.width - 64);
  g.fillText(name, canvas.width / 2 + 6, canvas.height / 2 + 3);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

export function menuCaseTexture(name: string, colours: BoardColours = {}): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 384;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = colours.bg ?? "#efe6d2";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = colours.fg ?? "#3d3328";
  g.lineWidth = 14;
  g.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  g.fillStyle = colours.accent ?? colours.fg ?? "#3d3328";
  g.fillRect(28, 30, canvas.width - 56, 34);
  g.font = '700 22px Georgia, serif';
  g.textAlign = "center";
  g.fillText(name.slice(0, 22), canvas.width / 2, 55);
  g.fillStyle = colours.fg ?? "#5a5040";
  for (let i = 0; i < 9; i++) {
    const y = 100 + i * 27;
    g.fillRect(34, y, 80 + ((i * 37) % 80), 6);
    g.fillRect(176, y, 34, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}
