"""
Close the Elevator -- character models.

Run inside Blender (or paste into the Blender MCP `execute_blender_code` tool).
Builds the low-poly PS1-style cast in a dedicated collection
"CloseTheElevator_Models" (leaving whatever else is in the file untouched):

  survivors : office worker, nurse, grandma, kid
  monsters  : walker, ghoul, brute

Every character is a hierarchy of rigid parts (body, head, armL, armR, legL,
legR), which the game animates in code. Geometry is authored facing -Y in
Blender and exported in PlayCanvas space (x, z, -y), so faces look toward +Z.
Colours are a small fixed palette exported alongside the meshes and baked into
vertex colours by the game.

Outputs:
  blender/close_the_elevator.blend   (source scene)
  src/assets/models.js               (geometry + palette, imported by the game)

Axis conventions (Blender): +X = character's left, -Y = front, +Z = up.
"""
import bpy
import json
import math
import os
from mathutils import Vector

ROOT = r"D:/GIT/minit-close-elevator"
COLLECTION_NAME = "CloseTheElevator_Models"
PALETTE = {
    # neutrals
    "black": "#0c0a0f", "shadow": "#1b1720", "charcoal": "#2b2731",
    "white": "#ece7da", "offwhite": "#c8c1b1", "bone": "#d8cfae", "teeth": "#e7e0c4",
    # reds / warm
    "red": "#b3262c", "darkred": "#6f1519", "blood": "#7c0e14", "blood_dk": "#490a0e",
    "brightred": "#ff3826", "orange": "#d0752e", "brown": "#6e4a2c", "darkbrown": "#3e2a1c",
    # metals / greys
    "gray": "#75787f", "darkgray": "#3c3f48", "lightgray": "#a6a8ab", "metal": "#8e979d",
    "steel_dk": "#566069", "slate": "#4a5560", "brass": "#b39245",
    # hair
    "hair_brown": "#4c301f", "hair_dark": "#1e1715", "hair_blond": "#c59e4c",
    "hair_gray": "#b8b4ad", "hair_white": "#e5e1d7",
    # human skin
    "skin_light": "#e3b18f", "skin_tan": "#c58d63", "skin_brown": "#8a5c40",
    "skin_old": "#d8bca6", "skin_shadow": "#af7d61", "eye_white": "#f4f0e4", "eye_dark": "#17121a",
    # survivor clothes
    "shirt_white": "#ded9cd", "shirt_shade": "#b5afa1", "tie_red": "#a9212b",
    "navy": "#2b3348", "trouser": "#4b4751", "shoe_brown": "#4d2f1e", "shoe_black": "#161418",
    "scrub_teal": "#2f8e88", "scrub_dk": "#1f6361", "cap_white": "#ece8dd",
    "cardigan": "#9878b4", "cardigan_dk": "#7a5e96", "blouse_mint": "#a6c6af", "skirt_plum": "#4e3654",
    "purse": "#7b4a2a", "kid_yellow": "#e1b63b", "kid_yellow_dk": "#b98f24",
    "kid_blue": "#3b5f9e", "kid_red": "#bd3a2c", "sneaker": "#e6e2d6",
    # monsters
    "z_green": "#7f9a5d", "z_green_dk": "#56703f", "z_green_lt": "#9bb377",
    "z_pale": "#8ea4aa", "z_pale_dk": "#5e747c", "z_pale_lt": "#b7c7c9",
    "z_olive": "#8a7a5e", "z_olive_dk": "#5f5542",
    "z_gown": "#9aa7b2", "z_gown_dk": "#6c7985",
    "z_shirt": "#85837a", "z_shirt_dk": "#5f5d57",
    "z_pants": "#343849", "z_pants_dk": "#23263a",
    "z_apron": "#6b5947", "z_apron_dk": "#493d31",
    "z_eye": "#e8e06a", "z_eye_red": "#ff3a24", "z_eye_white": "#dff3ff",
}
PAL_NAMES = list(PALETTE.keys())
PAL = {name: i for i, name in enumerate(PAL_NAMES)}


def hex_to_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


class Part:
    """A rigid piece of a character. Vertices are relative to the part pivot."""

    def __init__(self, name, parent, pivot):
        self.name = name
        self.parent = parent
        self.pivot = tuple(pivot)
        self.v = []
        self.faces = []

    def face(self, pts, color):
        i0 = len(self.v)
        for p in pts:
            self.v.append(p)
        self.faces.append((tuple(range(i0, i0 + len(pts))), PAL[color]))

    # ---- rectangular frustum / box -------------------------------------
    def frustum(self, cx, cy, z0, z1, w0, d0, w1, d1, color,
                shift_y1=0.0, top_color=None, bottom_color=None, side_color=None):
        b = [(cx - w0 / 2, cy - d0 / 2, z0), (cx + w0 / 2, cy - d0 / 2, z0),
             (cx + w0 / 2, cy + d0 / 2, z0), (cx - w0 / 2, cy + d0 / 2, z0)]
        t = [(cx - w1 / 2, cy + shift_y1 - d1 / 2, z1), (cx + w1 / 2, cy + shift_y1 - d1 / 2, z1),
             (cx + w1 / 2, cy + shift_y1 + d1 / 2, z1), (cx - w1 / 2, cy + shift_y1 + d1 / 2, z1)]
        # indices: 0 = left-front, 1 = right-front, 2 = right-back, 3 = left-back
        self.face([b[0], b[1], t[1], t[0]], color)                 # front (-Y)
        self.face([b[2], b[3], t[3], t[2]], side_color or color)  # back (+Y)
        self.face([b[1], b[2], t[2], t[1]], side_color or color)  # right (+X)
        self.face([b[3], b[0], t[0], t[3]], side_color or color)  # left (-X)
        self.face([t[0], t[1], t[2], t[3]], top_color or color)   # top (+Z)
        self.face([b[3], b[2], b[1], b[0]], bottom_color or color)  # bottom (-Z)

    def box(self, x0, x1, y0, y1, z0, z1, color, **kw):
        self.frustum((x0 + x1) / 2, (y0 + y1) / 2, z0, z1, x1 - x0, y1 - y0,
                     x1 - x0, y1 - y0, color, **kw)

    # ---- n-sided tapered prism -----------------------------------------
    def prism(self, cx, cy, z0, z1, rx0, ry0, rx1, ry1, color, n=6,
              top_color=None, bottom_color=None, shift_y1=0.0):
        def ring(rx, ry, z, sy):
            pts = []
            for k in range(n):
                a = -math.pi / 2 + math.pi / n + 2 * math.pi * k / n
                pts.append((cx + rx * math.cos(a), cy + sy + ry * math.sin(a), z))
            return pts
        b = ring(rx0, ry0, z0, 0.0)
        t = ring(rx1, ry1, z1, shift_y1)
        for k in range(n):
            k2 = (k + 1) % n
            self.face([b[k], b[k2], t[k2], t[k]], color)
        self.face(t, top_color or color)
        self.face(list(reversed(b)), bottom_color or color)

    # ---- flat plates (single sided, facing outward) ---------------------
    def front(self, x0, x1, z0, z1, y, color):
        self.face([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], color)

    def back(self, x0, x1, z0, z1, y, color):
        self.face([(x1, y, z0), (x0, y, z0), (x0, y, z1), (x1, y, z1)], color)

    def right(self, x, y0, y1, z0, z1, color):
        self.face([(x, y0, z0), (x, y1, z0), (x, y1, z1), (x, y0, z1)], color)

    def left(self, x, y0, y1, z0, z1, color):
        self.face([(x, y1, z0), (x, y0, z0), (x, y0, z1), (x, y1, z1)], color)

    def quad(self, p0, p1, p2, p3, color):
        self.face([p0, p1, p2, p3], color)

    def tri(self, p0, p1, p2, color):
        self.face([p0, p1, p2], color)

    def front_slope(self, x0, x1, z0, z1, y0, y1, color):
        """Plate on the front face where y changes with z (slanted chests)."""
        self.face([(x0, y0, z0), (x1, y0, z0), (x1, y1, z1), (x0, y1, z1)], color)


def makeup(d, name, parent, pivot):
    p = Part(name, parent, pivot)
    d[name] = p
    return p


def new_skeleton(hip_z, head_z, shoulder_x, shoulder_z, hip_x, leg_pivot_z):
    """Returns the six parts every character shares."""
    d = {}
    body = makeup(d, "body", None, (0, 0, hip_z))
    makeup(d, "head", "body", (0, 0, head_z))
    makeup(d, "armL", "body", (shoulder_x, 0, shoulder_z))
    makeup(d, "armR", "body", (-shoulder_x, 0, shoulder_z))
    makeup(d, "legL", "body", (hip_x, 0, leg_pivot_z))
    makeup(d, "legR", "body", (-hip_x, 0, leg_pivot_z))
    return d


# =========================================================================
#  SURVIVORS
# =========================================================================
def survivor_office():
    d = new_skeleton(0.86, 0.56, 0.235, 0.49, 0.095, -0.035)
    b = d["body"]
    # trousers + belt + shirt
    b.frustum(0, 0, -0.10, 0.10, 0.33, 0.20, 0.35, 0.21, "navy")
    b.frustum(0, 0, 0.055, 0.115, 0.36, 0.222, 0.36, 0.222, "darkbrown")
    b.front(-0.028, 0.028, 0.065, 0.105, -0.114, "brass")
    b.frustum(0, 0, 0.10, 0.54, 0.35, 0.21, 0.42, 0.215, "shirt_white")
    fy = -0.113
    # shirt placket, tie, collar
    b.front(-0.012, 0.012, 0.13, 0.50, fy, "shirt_shade")
    b.front(-0.030, 0.030, 0.29, 0.49, fy - 0.003, "tie_red")
    b.tri((-0.030, fy - 0.003, 0.29), (0.030, fy - 0.003, 0.29), (0.0, fy - 0.003, 0.245), "tie_red")
    b.front(-0.036, 0.036, 0.485, 0.545, fy - 0.003, "tie_red")
    b.quad((-0.082, fy - 0.001, 0.545), (-0.038, fy - 0.001, 0.545), (-0.012, fy - 0.001, 0.475), (-0.052, fy - 0.001, 0.49), "shirt_white")
    b.quad((0.082, fy - 0.001, 0.545), (0.038, fy - 0.001, 0.545), (0.012, fy - 0.001, 0.475), (0.052, fy - 0.001, 0.49), "shirt_white")
    # ID badge, pocket, pen, buttons
    b.front(0.085, 0.165, 0.36, 0.435, fy - 0.001, "white")
    b.front(0.094, 0.156, 0.398, 0.41, fy - 0.003, "gray")
    b.front(0.105, 0.145, 0.36, 0.378, fy - 0.003, "shirt_shade")
    b.front(0.112, 0.138, 0.435, 0.46, fy - 0.001, "steel_dk")
    b.front(0.065, 0.152, 0.255, 0.268, fy - 0.001, "shirt_shade")
    b.front(0.10, 0.109, 0.27, 0.325, fy - 0.002, "navy")
    # blood spatter on the shirt
    b.front(-0.155, -0.11, 0.17, 0.215, fy - 0.002, "blood")
    b.front(-0.125, -0.09, 0.135, 0.175, fy - 0.002, "blood")
    b.front(-0.11, -0.092, 0.075, 0.14, fy - 0.002, "blood_dk")
    # back sweat stain
    b.back(-0.06, 0.06, 0.25, 0.42, 0.113, "shirt_shade")

    h = d["head"]
    h.box(-0.05, 0.05, -0.05, 0.05, 0.0, 0.07, "skin_light")
    h.box(-0.10, 0.10, -0.10, 0.10, 0.045, 0.31, "skin_light")
    h.box(-0.075, 0.075, -0.10, 0.03, 0.015, 0.055, "skin_shadow")
    h.box(0.10, 0.124, -0.015, 0.04, 0.165, 0.235, "skin_light")
    h.box(-0.124, -0.10, -0.015, 0.04, 0.165, 0.235, "skin_light")
    # hair: top, back, sides, parted fringe
    h.box(-0.112, 0.112, -0.108, 0.114, 0.285, 0.345, "hair_brown")
    h.box(-0.112, 0.112, 0.092, 0.118, 0.09, 0.30, "hair_brown")
    h.box(0.098, 0.118, -0.05, 0.10, 0.17, 0.30, "hair_brown")
    h.box(-0.118, -0.098, -0.05, 0.10, 0.17, 0.30, "hair_brown")
    h.box(-0.112, 0.025, -0.114, -0.096, 0.252, 0.315, "hair_brown")
    h.box(0.055, 0.112, -0.114, -0.096, 0.235, 0.30, "hair_brown")
    # face
    fy = -0.104
    h.front(-0.07, -0.024, 0.19, 0.228, fy, "eye_white")
    h.front(0.024, 0.07, 0.19, 0.228, fy, "eye_white")
    h.front(-0.055, -0.037, 0.197, 0.219, fy - 0.002, "eye_dark")
    h.front(0.037, 0.055, 0.197, 0.219, fy - 0.002, "eye_dark")
    # glasses frames
    for y in (fy - 0.004,):
        h.front(-0.078, -0.016, 0.232, 0.242, y, "shadow")
        h.front(0.016, 0.078, 0.232, 0.242, y, "shadow")
        h.front(-0.075, -0.019, 0.174, 0.182, y, "shadow")
        h.front(0.019, 0.075, 0.174, 0.182, y, "shadow")
        h.front(-0.08, -0.072, 0.18, 0.24, y, "shadow")
        h.front(0.072, 0.08, 0.18, 0.24, y, "shadow")
        h.front(-0.02, -0.012, 0.188, 0.238, y, "shadow")
        h.front(0.012, 0.02, 0.188, 0.238, y, "shadow")
        h.front(-0.012, 0.012, 0.205, 0.217, y, "shadow")
    h.front(-0.074, -0.02, 0.246, 0.259, fy, "hair_brown")
    h.front(0.02, 0.074, 0.246, 0.259, fy, "hair_brown")
    h.box(-0.012, 0.012, -0.126, -0.10, 0.152, 0.205, "skin_shadow")
    h.front(-0.042, 0.042, 0.096, 0.112, fy - 0.001, "skin_shadow")
    h.front(-0.03, 0.03, 0.101, 0.108, fy - 0.002, "shadow")
    h.front(-0.052, -0.036, 0.086, 0.098, fy - 0.002, "shadow")
    h.front(0.036, 0.052, 0.086, 0.098, fy - 0.002, "shadow")

    for side, arm in ((1, d["armL"]), (-1, d["armR"])):
        x = 0.008 * side
        arm.box(-0.062 + x, 0.078 + x, -0.062, 0.062, -0.015, 0.08, "shirt_white")
        arm.prism(x, 0, 0.03, -0.30, 0.064, 0.072, 0.055, 0.062, "shirt_white", n=6)
        arm.prism(x, 0, -0.29, -0.52, 0.054, 0.062, 0.047, 0.052, "shirt_white", n=6)
        arm.prism(x, 0, -0.545, -0.515, 0.052, 0.057, 0.052, 0.057, "shirt_shade", n=6)
        arm.box(x - 0.038, x + 0.038, -0.04, 0.04, -0.615, -0.535, "skin_light")
        arm.box(x - 0.02, x + 0.012, -0.058, -0.038, -0.59, -0.545, "skin_light")
    d["armL"].prism(0.008, 0, -0.445, -0.405, 0.058, 0.065, 0.058, 0.065, "blood", n=6)

    for side, leg in ((1, d["legL"]), (-1, d["legR"])):
        x = 0.0
        leg.prism(x, 0, 0.045, -0.42, 0.08, 0.084, 0.065, 0.07, "navy", n=6)
        leg.prism(x, 0, -0.41, -0.735, 0.064, 0.07, 0.053, 0.057, "navy", n=6)
        leg.box(-0.063, 0.063, -0.185, 0.07, -0.80, -0.735, "shoe_brown")
        leg.box(-0.067, 0.067, -0.19, 0.075, -0.825, -0.80, "shadow")
        leg.front(-0.03, 0.03, -0.80, -0.785, -0.188, "shoe_black")
    return d, 1.76


def survivor_nurse():
    d = new_skeleton(0.80, 0.52, 0.21, 0.455, 0.09, -0.03)
    b = d["body"]
    b.frustum(0, 0, -0.10, 0.11, 0.32, 0.20, 0.33, 0.205, "scrub_teal")
    b.frustum(0, 0, 0.10, 0.50, 0.33, 0.20, 0.375, 0.205, "scrub_teal")
    fy = -0.108
    # V-neck with white undershirt, tie at waist
    b.tri((-0.058, fy, 0.475), (0.058, fy, 0.475), (0.0, fy, 0.385), "white")
    b.front(-0.062, -0.046, 0.385, 0.482, fy - 0.001, "scrub_dk")
    b.front(0.046, 0.062, 0.385, 0.482, fy - 0.001, "scrub_dk")
    b.front(-0.17, 0.17, 0.13, 0.148, fy - 0.001, "scrub_dk")
    b.front(0.07, 0.152, 0.205, 0.325, fy - 0.001, "scrub_dk")
    b.front(0.078, 0.144, 0.318, 0.33, fy - 0.002, "scrub_teal")
    b.front(0.085, 0.1, 0.30, 0.345, fy - 0.002, "white")
    # ID badge
    b.front(-0.152, -0.078, 0.335, 0.41, fy - 0.001, "white")
    b.front(-0.145, -0.085, 0.372, 0.385, fy - 0.002, "scrub_dk")
    b.front(-0.145, -0.085, 0.35, 0.36, fy - 0.002, "gray")
    b.front(-0.128, -0.102, 0.41, 0.435, fy - 0.001, "steel_dk")
    # blood smears
    b.front(0.105, 0.15, 0.30, 0.37, fy - 0.002, "blood")
    b.front(0.132, 0.15, 0.235, 0.31, fy - 0.002, "blood")
    b.front(-0.12, -0.075, 0.16, 0.20, fy - 0.002, "blood_dk")

    h = d["head"]
    h.box(-0.046, 0.046, -0.046, 0.046, 0.0, 0.07, "skin_tan")
    h.box(-0.098, 0.098, -0.10, 0.10, 0.045, 0.30, "skin_tan")
    h.box(-0.072, 0.072, -0.10, 0.03, 0.015, 0.055, "skin_shadow")
    h.box(0.098, 0.12, -0.015, 0.04, 0.16, 0.225, "skin_tan")
    h.box(-0.12, -0.098, -0.015, 0.04, 0.16, 0.225, "skin_tan")
    # hair with bun
    h.box(-0.108, 0.108, -0.108, 0.112, 0.272, 0.328, "hair_brown")
    h.box(-0.108, 0.108, 0.092, 0.116, 0.08, 0.30, "hair_brown")
    h.box(0.096, 0.116, -0.055, 0.10, 0.15, 0.29, "hair_brown")
    h.box(-0.116, -0.096, -0.055, 0.10, 0.15, 0.29, "hair_brown")
    h.box(-0.11, 0.04, -0.114, -0.096, 0.245, 0.295, "hair_brown")
    h.box(-0.065, 0.065, 0.112, 0.18, 0.13, 0.25, "hair_brown")
    h.box(-0.04, 0.04, 0.176, 0.20, 0.16, 0.225, "hair_brown")
    # nurse cap with red cross
    h.box(-0.088, 0.088, -0.104, 0.035, 0.31, 0.372, "cap_white", top_color="cap_white")
    h.front(-0.014, 0.014, 0.322, 0.365, -0.108, "red")
    h.front(-0.032, 0.032, 0.336, 0.352, -0.109, "red")
    # face
    fy = -0.104
    h.front(-0.066, -0.024, 0.185, 0.222, fy, "eye_white")
    h.front(0.024, 0.066, 0.185, 0.222, fy, "eye_white")
    h.front(-0.052, -0.03, 0.19, 0.218, fy - 0.002, "eye_dark")
    h.front(0.03, 0.052, 0.19, 0.218, fy - 0.002, "eye_dark")
    h.front(-0.052, -0.036, 0.208, 0.214, fy - 0.003, "eye_white")
    h.front(0.036, 0.052, 0.208, 0.214, fy - 0.003, "eye_white")
    h.quad((-0.072, fy, 0.238), (-0.022, fy, 0.251), (-0.022, fy, 0.258), (-0.072, fy, 0.245), "hair_brown")
    h.quad((0.072, fy, 0.238), (0.022, fy, 0.251), (0.022, fy, 0.258), (0.072, fy, 0.245), "hair_brown")
    h.box(-0.01, 0.01, -0.122, -0.10, 0.15, 0.19, "skin_shadow")
    h.front(-0.034, 0.034, 0.098, 0.114, fy - 0.001, "skin_shadow")
    h.front(-0.024, 0.024, 0.101, 0.109, fy - 0.002, "shadow")
    h.front(-0.045, -0.03, 0.09, 0.102, fy - 0.002, "shadow")
    h.front(0.03, 0.045, 0.09, 0.102, fy - 0.002, "shadow")

    for side, arm in ((1, d["armL"]), (-1, d["armR"])):
        x = 0.008 * side
        arm.box(-0.06 + x, 0.07 + x, -0.058, 0.058, -0.015, 0.075, "scrub_teal")
        arm.prism(x, 0, 0.03, -0.24, 0.06, 0.066, 0.055, 0.06, "scrub_teal", n=6)
        arm.prism(x, 0, -0.235, -0.52, 0.048, 0.052, 0.04, 0.044, "skin_tan", n=6)
        arm.box(x - 0.036, x + 0.036, -0.036, 0.036, -0.60, -0.52, "skin_tan")
        arm.box(x - 0.018, x + 0.012, -0.052, -0.034, -0.575, -0.53, "skin_tan")
    d["armR"].prism(-0.008, 0, -0.47, -0.43, 0.046, 0.05, 0.046, 0.05, "blood", n=6)

    for side, leg in ((1, d["legL"]), (-1, d["legR"])):
        leg.prism(0, 0, 0.045, -0.42, 0.075, 0.08, 0.062, 0.066, "scrub_teal", n=6)
        leg.prism(0, 0, -0.41, -0.71, 0.06, 0.065, 0.05, 0.054, "scrub_teal", n=6)
        leg.box(-0.06, 0.06, -0.175, 0.065, -0.745, -0.69, "cap_white")
        leg.box(-0.063, 0.063, -0.18, 0.07, -0.77, -0.745, "shirt_shade")
        leg.front(-0.028, 0.028, -0.735, -0.722, -0.178, "white")
    return d, 1.68


def survivor_grandma():
    d = new_skeleton(0.74, 0.50, 0.20, 0.44, 0.085, -0.03)
    b = d["body"]
    # long skirt + mint blouse + lavender cardigan panels
    b.frustum(0, 0, -0.405, 0.10, 0.43, 0.31, 0.33, 0.205, "skirt_plum")
    b.front(-0.13, -0.05, -0.36, -0.05, -0.146, "cardigan_dk") if False else None
    b.frustum(0, 0, 0.06, 0.50, 0.32, 0.20, 0.35, 0.205, "blouse_mint", shift_y1=-0.012)
    fy = -0.121
    # cardigan front panels, trim, centre blouse + pearls
    b.quad((-0.17, -0.10, 0.06), (-0.046, -0.10, 0.06), (-0.05, fy, 0.50), (-0.185, fy, 0.50), "cardigan")
    b.quad((0.17, -0.10, 0.06), (0.046, -0.10, 0.06), (0.05, fy, 0.50), (0.185, fy, 0.50), "cardigan")
    b.front(-0.062, -0.044, 0.065, 0.50, fy - 0.002, "cardigan_dk")
    b.front(0.044, 0.062, 0.065, 0.50, fy - 0.002, "cardigan_dk")
    b.box(-0.19, -0.165, fy, 0.105, 0.05, 0.48, "cardigan")
    b.box(0.165, 0.19, fy, 0.105, 0.05, 0.48, "cardigan")
    b.back(-0.18, 0.18, 0.05, 0.49, 0.106, "cardigan")
    for z in (0.17, 0.26, 0.35, 0.44):
        b.front(-0.011, 0.011, z, z + 0.022, fy - 0.004, "white")
    b.front(-0.12, -0.06, 0.12, 0.20, fy - 0.002, "cardigan_dk")
    # brooch
    b.front(-0.11, -0.08, 0.41, 0.44, fy - 0.004, "brass")

    h = d["head"]
    h.box(-0.044, 0.044, -0.044, 0.044, 0.0, 0.07, "skin_old")
    h.box(-0.096, 0.096, -0.098, 0.098, 0.045, 0.29, "skin_old")
    h.box(-0.07, 0.07, -0.098, 0.03, 0.015, 0.055, "skin_shadow")
    h.box(0.096, 0.118, -0.015, 0.04, 0.155, 0.22, "skin_old")
    h.box(-0.118, -0.096, -0.015, 0.04, 0.155, 0.22, "skin_old")
    # grey hair + bun
    h.box(-0.106, 0.106, -0.106, 0.11, 0.262, 0.325, "hair_gray")
    h.box(-0.106, 0.106, 0.09, 0.114, 0.07, 0.29, "hair_gray")
    h.box(0.094, 0.114, -0.06, 0.10, 0.12, 0.285, "hair_gray")
    h.box(-0.114, -0.094, -0.06, 0.10, 0.12, 0.285, "hair_gray")
    h.quad((-0.108, -0.112, 0.25), (-0.005, -0.112, 0.30), (0.012, -0.112, 0.26), (-0.09, -0.112, 0.225), "hair_gray")
    h.quad((0.108, -0.112, 0.25), (0.012, -0.112, 0.30), (0.0, -0.112, 0.255), (0.085, -0.112, 0.225), "hair_gray")
    h.box(-0.058, 0.058, 0.112, 0.178, 0.13, 0.25, "hair_gray")
    h.box(-0.034, 0.034, 0.174, 0.2, 0.155, 0.228, "hair_gray")
    # face: half-moon glasses, wrinkles, warm worried mouth
    fy = -0.102
    h.front(-0.064, -0.026, 0.182, 0.215, fy, "eye_white")
    h.front(0.026, 0.064, 0.182, 0.215, fy, "eye_white")
    h.front(-0.05, -0.034, 0.187, 0.207, fy - 0.002, "eye_dark")
    h.front(0.034, 0.05, 0.187, 0.207, fy - 0.002, "eye_dark")
    for x0, x1 in ((-0.072, -0.014), (0.014, 0.072)):
        h.front(x0, x1, 0.23, 0.238, fy - 0.004, "brass")
        h.front(x0 + 0.004, x1 - 0.004, 0.168, 0.176, fy - 0.004, "brass")
        h.front(x0, x0 + 0.007, 0.172, 0.235, fy - 0.004, "brass")
        h.front(x1 - 0.007, x1, 0.172, 0.235, fy - 0.004, "brass")
    h.front(-0.014, 0.014, 0.195, 0.207, fy - 0.004, "brass")
    h.front(-0.078, -0.016, 0.243, 0.252, fy, "hair_gray")
    h.front(0.016, 0.078, 0.243, 0.252, fy, "hair_gray")
    h.front(-0.055, 0.055, 0.262, 0.268, fy, "skin_shadow")
    h.front(-0.03, 0.03, 0.272, 0.276, fy, "skin_shadow")
    h.box(-0.011, 0.011, -0.12, -0.098, 0.148, 0.188, "skin_shadow")
    h.front(-0.038, 0.038, 0.098, 0.112, fy - 0.001, "skin_shadow")
    h.front(-0.03, 0.03, 0.094, 0.104, fy - 0.002, "darkred")
    h.front(-0.15, -0.09, 0.02, 0.035, -0.15, "blood") if False else None

    for side, arm in ((1, d["armL"]), (-1, d["armR"])):
        x = 0.008 * side
        arm.box(-0.058 + x, 0.068 + x, -0.056, 0.056, -0.015, 0.075, "cardigan")
        arm.prism(x, 0, 0.03, -0.33, 0.058, 0.064, 0.05, 0.055, "cardigan", n=6)
        arm.prism(x, 0, -0.32, -0.45, 0.048, 0.053, 0.04, 0.044, "cardigan", n=6)
        arm.prism(x, 0, -0.472, -0.45, 0.043, 0.047, 0.043, 0.047, "cardigan_dk", n=6)
        arm.box(x - 0.034, x + 0.034, -0.034, 0.034, -0.535, -0.47, "skin_old")
    # handbag on the right arm
    ar = d["armR"]
    ax = -0.008
    ar.box(ax - 0.085, ax + 0.075, -0.085, 0.035, -0.68, -0.50, "purse")
    ar.front(ax - 0.085, ax + 0.075, -0.58, -0.50, -0.089, "darkbrown")
    ar.front(ax - 0.015, ax + 0.015, -0.60, -0.575, -0.092, "brass")
    ar.box(ax - 0.012, ax + 0.012, -0.045, -0.025, -0.50, -0.44, "darkbrown")

    for side, leg in ((1, d["legL"]), (-1, d["legR"])):
        leg.prism(0, 0, 0.045, -0.42, 0.068, 0.072, 0.056, 0.06, "darkgray", n=6)
        leg.prism(0, 0, -0.41, -0.65, 0.054, 0.058, 0.044, 0.048, "darkgray", n=6)
        leg.box(-0.055, 0.055, -0.15, 0.06, -0.69, -0.64, "shoe_black")
        leg.box(-0.058, 0.058, -0.155, 0.065, -0.71, -0.69, "shadow")
    return d, 1.58


def survivor_kid():
    d = new_skeleton(0.58, 0.42, 0.17, 0.37, 0.075, -0.025)
    b = d["body"]
    b.frustum(0, 0, -0.15, 0.02, 0.27, 0.18, 0.29, 0.19, "kid_blue")
    b.frustum(0, 0, -0.08, 0.41, 0.34, 0.215, 0.33, 0.20, "kid_yellow")
    fy = -0.111
    b.front(-0.008, 0.008, -0.075, 0.40, fy - 0.001, "kid_yellow_dk")
    b.front(-0.018, 0.018, 0.33, 0.352, fy - 0.004, "steel_dk")
    b.front(-0.155, -0.085, 0.045, 0.058, fy - 0.001, "kid_yellow_dk")
    b.front(0.085, 0.155, 0.045, 0.058, fy - 0.001, "kid_yellow_dk")
    # backpack straps + pack
    b.front(-0.125, -0.092, 0.10, 0.39, fy - 0.002, "kid_blue")
    b.front(0.092, 0.125, 0.10, 0.39, fy - 0.002, "kid_blue")
    b.front(-0.11, -0.104, 0.20, 0.225, fy - 0.004, "brass")
    b.front(0.104, 0.11, 0.20, 0.225, fy - 0.004, "brass")
    b.front(-0.14, 0.14, 0.0, 0.055, fy - 0.001, "kid_yellow_dk")
    b.box(-0.14, 0.14, 0.10, 0.24, 0.06, 0.38, "kid_blue")
    b.back(-0.1, 0.1, 0.12, 0.22, 0.243, "kid_yellow_dk")
    b.back(-0.1, 0.1, 0.27, 0.31, 0.243, "kid_blue")

    h = d["head"]
    h.box(-0.044, 0.044, -0.044, 0.044, 0.0, 0.07, "skin_light")
    h.box(-0.105, 0.105, -0.105, 0.105, 0.045, 0.32, "skin_light")
    h.box(-0.075, 0.075, -0.105, 0.03, 0.012, 0.055, "skin_shadow")
    h.box(0.105, 0.128, -0.015, 0.045, 0.155, 0.23, "skin_light")
    h.box(-0.128, -0.105, -0.015, 0.045, 0.155, 0.23, "skin_light")
    # hair under the cap
    h.box(-0.11, 0.11, 0.088, 0.115, 0.08, 0.3, "hair_brown")
    h.box(0.098, 0.115, -0.06, 0.10, 0.14, 0.29, "hair_brown")
    h.box(-0.115, -0.098, -0.06, 0.10, 0.14, 0.29, "hair_brown")
    h.box(-0.106, -0.02, -0.116, -0.10, 0.245, 0.295, "hair_brown")
    h.box(0.04, 0.106, -0.116, -0.10, 0.252, 0.295, "hair_brown")
    # red cap with white patch and brim
    h.box(-0.117, 0.117, -0.112, 0.118, 0.295, 0.365, "kid_red")
    h.box(-0.105, 0.105, -0.255, -0.105, 0.302, 0.328, "kid_red")
    h.front(-0.04, 0.04, 0.318, 0.352, -0.115, "white")
    h.front(-0.014, 0.014, 0.322, 0.348, -0.117, "kid_red")
    # face
    fy = -0.109
    h.front(-0.075, -0.024, 0.165, 0.225, fy, "eye_white")
    h.front(0.024, 0.075, 0.165, 0.225, fy, "eye_white")
    h.front(-0.06, -0.03, 0.172, 0.214, fy - 0.002, "eye_dark")
    h.front(0.03, 0.06, 0.172, 0.214, fy - 0.002, "eye_dark")
    h.front(-0.054, -0.042, 0.2, 0.212, fy - 0.003, "eye_white")
    h.front(0.042, 0.054, 0.2, 0.212, fy - 0.003, "eye_white")
    h.quad((-0.08, fy, 0.236), (-0.02, fy, 0.25), (-0.02, fy, 0.258), (-0.08, fy, 0.244), "hair_brown")
    h.quad((0.08, fy, 0.236), (0.02, fy, 0.25), (0.02, fy, 0.258), (0.08, fy, 0.244), "hair_brown")
    h.box(-0.012, 0.012, -0.128, -0.105, 0.145, 0.18, "skin_shadow")
    h.front(-0.032, 0.032, 0.085, 0.14, fy - 0.001, "skin_shadow")
    h.front(-0.024, 0.024, 0.09, 0.134, fy - 0.002, "darkred")
    h.front(-0.016, 0.016, 0.115, 0.126, fy - 0.003, "eye_white")

    for side, arm in ((1, d["armL"]), (-1, d["armR"])):
        x = 0.008 * side
        arm.box(-0.052 + x, 0.06 + x, -0.05, 0.05, -0.015, 0.07, "kid_yellow")
        arm.prism(x, 0, 0.03, -0.29, 0.054, 0.06, 0.048, 0.052, "kid_yellow", n=6)
        arm.prism(x, 0, -0.285, -0.41, 0.04, 0.044, 0.034, 0.037, "skin_light", n=6)
        arm.box(x - 0.032, x + 0.032, -0.032, 0.032, -0.475, -0.41, "skin_light")
        arm.box(x - 0.016, x + 0.01, -0.046, -0.03, -0.455, -0.415, "skin_light")

    for side, leg in ((1, d["legL"]), (-1, d["legR"])):
        leg.prism(0, 0, 0.04, -0.075, 0.066, 0.07, 0.064, 0.068, "kid_blue", n=6)
        leg.prism(0, 0, -0.07, -0.37, 0.056, 0.06, 0.045, 0.048, "skin_light", n=6)
        leg.prism(0, 0, -0.405, -0.36, 0.048, 0.052, 0.048, 0.052, "white", n=6)
        leg.box(-0.058, 0.058, -0.155, 0.065, -0.52, -0.42, "sneaker")
        leg.box(-0.062, 0.062, -0.16, 0.07, -0.555, -0.52, "kid_red")
        leg.front(-0.045, 0.045, -0.515, -0.495, -0.158, "kid_red")
        leg.front(-0.035, 0.035, -0.47, -0.46, -0.158, "kid_red")
    # sticking plaster on the left shin
    d["legL"].front(-0.01, 0.045, -0.26, -0.235, -0.06, "white")
    d["legL"].front(0.008, 0.027, -0.278, -0.217, -0.061, "skin_old")
    return d, 1.38


# =========================================================================
#  MONSTERS
# =========================================================================
def monster_walker():
    d = new_skeleton(0.86, 0.58, 0.25, 0.50, 0.10, -0.03)
    b = d["body"]
    b.frustum(0, 0, -0.10, 0.10, 0.31, 0.20, 0.31, 0.20, "z_pants")
    b.front(-0.03, 0.03, -0.02, 0.10, -0.103, "shadow")            # fly / tear
    b.frustum(0, 0, 0.08, 0.54, 0.31, 0.20, 0.41, 0.215, "z_shirt")
    fy = -0.112
    # torn chest hole with ribs
    b.front(-0.15, -0.055, 0.115, 0.235, fy - 0.002, "shadow")
    b.front(-0.14, -0.065, 0.125, 0.225, fy - 0.003, "z_green_dk")
    b.front(-0.132, -0.072, 0.155, 0.172, fy - 0.004, "bone")
    b.front(-0.132, -0.072, 0.19, 0.207, fy - 0.004, "bone")
    b.front(-0.118, -0.088, 0.13, 0.225, fy - 0.005, "blood")
    # second tear high on the chest
    b.front(0.045, 0.15, 0.33, 0.43, fy - 0.002, "z_green")
    b.front(0.06, 0.12, 0.35, 0.375, fy - 0.004, "blood")
    b.front(0.088, 0.10, 0.27, 0.40, fy - 0.003, "blood")
    b.front(0.045, 0.062, 0.30, 0.37, fy - 0.003, "blood")
    # collar, dangling shirt rag, back tear
    b.front(-0.075, -0.01, 0.48, 0.55, fy - 0.001, "z_green")
    b.quad((0.03, fy, 0.10), (0.09, fy, 0.10), (0.07, fy, 0.015), (0.045, fy, 0.06), "z_shirt_dk")
    b.back(0.02, 0.15, 0.15, 0.33, 0.109, "z_green_dk")
    b.back(0.05, 0.11, 0.22, 0.26, 0.111, "blood")
    b.back(-0.16, -0.10, 0.10, 0.16, 0.103, "shadow")

    h = d["head"]
    h.box(-0.055, 0.055, -0.05, 0.05, 0.0, 0.09, "z_green_dk")
    h.box(-0.105, 0.105, -0.10, 0.105, 0.11, 0.34, "z_green")
    # scalp wound
    h.box(-0.045, 0.10, -0.075, 0.07, 0.335, 0.345, "blood")
    h.box(-0.025, 0.08, -0.055, 0.05, 0.345, 0.36, "bone")
    h.box(-0.01, 0.04, -0.03, 0.02, 0.36, 0.37, "blood_dk")
    # asymmetric eyes
    fy = -0.105
    h.front(-0.08, -0.028, 0.205, 0.25, fy, "shadow")
    h.front(-0.072, -0.03, 0.212, 0.244, fy - 0.002, "z_eye")
    h.front(-0.055, -0.04, 0.222, 0.237, fy - 0.003, "eye_dark")
    h.front(0.02, 0.075, 0.205, 0.245, fy, "shadow")
    h.front(0.035, 0.06, 0.215, 0.235, fy - 0.002, "z_eye_red")
    h.quad((-0.09, fy, 0.252), (-0.018, fy, 0.262), (-0.018, fy, 0.274), (-0.09, fy, 0.266), "z_green_dk")
    h.quad((0.09, fy, 0.252), (0.014, fy, 0.262), (0.014, fy, 0.274), (0.09, fy, 0.266), "z_green_dk")
    h.front(-0.016, -0.006, 0.158, 0.19, fy, "shadow")
    h.front(0.01, 0.02, 0.158, 0.19, fy, "shadow")
    # gaping mouth between upper head and hanging jaw
    h.front(-0.082, 0.072, 0.112, 0.165, fy - 0.001, "shadow")
    h.front(-0.075, 0.065, 0.118, 0.138, fy - 0.002, "blood_dk")
    for x0 in (-0.07, -0.04, -0.01, 0.02):
        h.front(x0, x0 + 0.018, 0.14, 0.165, fy - 0.003, "teeth")
    # hanging broken jaw
    h.box(-0.088, 0.082, -0.108, 0.035, -0.005, 0.108, "z_green_dk")
    h.front(-0.05, 0.06, 0.015, 0.075, -0.112, "blood")
    h.front(-0.065, -0.04, 0.075, 0.104, -0.112, "teeth")
    h.front(-0.02, 0.0, 0.075, 0.1, -0.112, "teeth")
    h.front(0.025, 0.045, 0.075, 0.1, -0.112, "teeth")
    h.front(0.0, 0.035, -0.003, 0.02, -0.112, "blood_dk")
    h.box(0.105, 0.125, -0.015, 0.035, 0.19, 0.245, "z_green_dk")
    h.box(-0.125, -0.105, -0.015, 0.035, 0.19, 0.245, "z_green_dk")
    # stray hair
    h.box(-0.105, -0.085, -0.04, 0.06, 0.24, 0.30, "shadow")
    h.box(0.02, 0.06, 0.105, 0.118, 0.2, 0.32, "shadow")

    # arms: ragged sleeve, long forearms, claw fingers
    for side, arm in ((1, d["armL"]), (-1, d["armR"])):
        x = 0.008 * side
        arm.box(-0.075 + x, 0.085 + x, -0.07, 0.07, -0.02, 0.085, "z_shirt")
        if side == 1:
            arm.prism(x, 0, 0.03, -0.14, 0.072, 0.078, 0.064, 0.068, "z_shirt", n=6)
            arm.prism(x, 0, -0.13, -0.38, 0.058, 0.062, 0.048, 0.052, "z_green", n=6)
            arm.prism(x, 0, -0.37, -0.64, 0.048, 0.052, 0.04, 0.044, "z_green_dk", n=6)
            arm.prism(x, 0, -0.50, -0.465, 0.05, 0.054, 0.052, 0.056, "blood", n=6)
        else:
            arm.prism(x, 0, 0.03, -0.27, 0.072, 0.078, 0.058, 0.062, "z_shirt", n=6)
            arm.prism(x, 0, -0.26, -0.40, 0.052, 0.056, 0.046, 0.05, "z_green", n=6)
            arm.prism(x, 0, -0.39, -0.64, 0.046, 0.05, 0.04, 0.044, "z_green", n=6)
            arm.front(x - 0.028, x + 0.026, -0.57, -0.46, -0.047, "blood")
            arm.front(x - 0.008, x + 0.01, -0.55, -0.48, -0.049, "bone")
        arm.box(x - 0.045, x + 0.05, -0.05, 0.045, -0.74, -0.64, "z_green_dk")
        for fx in (-0.036, -0.006, 0.024):
            arm.box(x + fx, x + fx + 0.02, -0.045, -0.005, -0.83, -0.735, "z_green")
            arm.box(x + fx, x + fx + 0.018, -0.04, -0.01, -0.86, -0.83, "bone")

    for side, leg in ((1, d["legL"]), (-1, d["legR"])):
        leg.prism(0, 0, 0.045, -0.42, 0.086, 0.09, 0.07, 0.075, "z_pants", n=6)
        if side == 1:
            leg.prism(0, 0, -0.41, -0.74, 0.066, 0.07, 0.052, 0.056, "z_green_dk", n=6)
            leg.front(-0.035, 0.03, -0.62, -0.52, -0.062, "blood")
            leg.box(-0.062, 0.062, -0.175, 0.07, -0.83, -0.74, "z_green_dk")
            leg.front(-0.02, 0.025, -0.80, -0.765, -0.177, "bone")
        else:
            leg.prism(0, 0, -0.41, -0.72, 0.066, 0.07, 0.055, 0.06, "z_pants", n=6)
            leg.front(-0.03, 0.02, -0.60, -0.53, -0.066, "blood")
            leg.box(-0.064, 0.064, -0.18, 0.07, -0.83, -0.72, "shoe_black")
            leg.front(-0.05, 0.03, -0.81, -0.79, -0.183, "steel_dk")
    return d, 1.86


def monster_ghoul():
    d = new_skeleton(0.95, 0.62, 0.24, 0.54, 0.085, -0.03)
    b = d["body"]
    b.frustum(0, 0, -0.10, 0.10, 0.27, 0.17, 0.27, 0.17, "z_gown_dk")
    b.frustum(0, 0, 0.08, 0.58, 0.27, 0.17, 0.35, 0.185, "z_pale_dk")
    fy = -0.096
    # open hospital gown over an exposed ribcage
    b.front(-0.06, 0.07, 0.14, 0.58, fy, "shadow")
    b.front(-0.05, 0.06, 0.16, 0.57, fy - 0.001, "z_pale_dk")
    b.front(-0.008, 0.018, 0.22, 0.56, fy - 0.002, "bone")
    for z in (0.31, 0.37, 0.43, 0.49):
        b.front(-0.048, -0.008, z, z + 0.022, fy - 0.003, "bone")
        b.front(0.018, 0.058, z, z + 0.022, fy - 0.003, "bone")
    b.front(-0.03, 0.04, 0.24, 0.30, fy - 0.004, "blood")
    b.front(0.02, 0.035, 0.12, 0.24, fy - 0.003, "blood")
    b.quad((-0.175, fy, 0.58), (-0.052, fy, 0.58), (-0.062, fy, 0.30), (-0.13, fy, 0.345), "z_gown")
    b.quad((0.175, fy, 0.58), (0.062, fy, 0.58), (0.07, fy, 0.33), (0.14, fy, 0.29), "z_gown")
    b.front(-0.16, -0.12, 0.40, 0.47, fy - 0.002, "z_gown_dk")
    b.front(0.11, 0.15, 0.35, 0.40, fy - 0.002, "blood")
    b.back(-0.14, 0.14, 0.33, 0.585, 0.093, "z_gown")
    b.back(-0.08, 0.02, 0.40, 0.5, 0.095, "z_gown_dk")
    # tattered gown skirt hanging from the waist
    b.frustum(0, 0, -0.34, 0.10, 0.36, 0.235, 0.29, 0.185, "z_gown")
    for x0, x1, zt in ((-0.18, -0.11, -0.40), (-0.07, 0.0, -0.36), (0.04, 0.13, -0.43), (0.12, 0.175, -0.37)):
        b.quad((x0, -0.118, -0.335), (x1, -0.118, -0.335), ((x0 + x1) / 2, -0.118, zt), ((x0 * 2 + x1) / 3, -0.118, zt + 0.02), "z_gown_dk")
    b.front(-0.13, -0.02, -0.22, -0.06, -0.12, "z_gown_dk")
    b.front(-0.09, -0.02, -0.16, 0.02, -0.122, "blood")
    b.front(0.05, 0.115, -0.3, -0.17, -0.122, "blood")
    b.front(0.06, 0.075, -0.2, -0.02, -0.121, "blood_dk")
    b.back(0.02, 0.1, -0.25, -0.05, 0.118, "blood")

    h = d["head"]
    h.box(-0.045, 0.045, -0.04, 0.04, 0.0, 0.105, "z_pale_dk")
    h.box(-0.09, 0.09, -0.10, 0.10, 0.09, 0.35, "z_pale")
    h.box(-0.09, -0.06, -0.07, -0.02, 0.31, 0.365, "z_pale_dk")
    h.box(0.06, 0.09, -0.07, -0.02, 0.31, 0.365, "z_pale_dk")
    fy = -0.104
    h.front(-0.072, -0.02, 0.215, 0.275, fy, "shadow")
    h.front(0.02, 0.072, 0.215, 0.275, fy, "shadow")
    h.front(-0.054, -0.04, 0.24, 0.258, fy - 0.002, "z_eye_white")
    h.front(0.04, 0.054, 0.24, 0.258, fy - 0.002, "z_eye_white")
    h.front(-0.012, -0.004, 0.185, 0.212, fy, "shadow")
    h.front(0.006, 0.014, 0.185, 0.212, fy, "shadow")
    # stretched mouth
    h.front(-0.08, 0.075, 0.105, 0.175, fy - 0.001, "shadow")
    h.front(-0.07, 0.065, 0.12, 0.16, fy - 0.002, "blood_dk")
    for x0 in (-0.068, -0.038, -0.008, 0.022, 0.05):
        h.front(x0, x0 + 0.012, 0.132, 0.175, fy - 0.003, "teeth")
    h.front(-0.045, 0.04, 0.075, 0.106, fy - 0.001, "blood")
    h.box(-0.078, 0.072, -0.098, 0.035, -0.012, 0.102, "z_pale_dk")
    h.front(-0.06, 0.055, 0.005, 0.07, -0.102, "blood")
    for x0 in (-0.058, -0.028, 0.002, 0.03):
        h.front(x0, x0 + 0.014, 0.068, 0.104, -0.103, "teeth")
    h.front(0.0, 0.035, -0.01, 0.02, -0.103, "blood_dk")
    h.box(0.09, 0.108, -0.01, 0.045, 0.19, 0.245, "z_pale_dk")
    h.box(-0.108, -0.09, -0.01, 0.045, 0.19, 0.245, "z_pale_dk")

    for side, arm in ((1, d["armL"]), (-1, d["armR"])):
        x = 0.008 * side
        arm.box(-0.06 + x, 0.068 + x, -0.058, 0.058, -0.02, 0.075, "z_pale")
        if side == -1:
            arm.prism(x, 0, 0.03, -0.16, 0.062, 0.066, 0.06, 0.064, "z_gown", n=6)
            arm.prism(x, 0, -0.15, -0.40, 0.048, 0.052, 0.04, 0.044, "z_pale", n=6)
        else:
            arm.prism(x, 0, 0.03, -0.40, 0.05, 0.054, 0.04, 0.044, "z_pale", n=6)
        arm.prism(x, 0, -0.39, -0.72, 0.04, 0.044, 0.03, 0.034, "z_pale_dk", n=6)
        arm.prism(x, 0, -0.56, -0.53, 0.043, 0.047, 0.043, 0.047, "blood", n=6)
        arm.box(x - 0.04, x + 0.04, -0.04, 0.035, -0.86, -0.71, "z_pale_dk")
        for fx in (-0.036, -0.008, 0.02):
            arm.box(x + fx, x + fx + 0.014, -0.032, 0.0, -0.99, -0.855, "z_pale")
            arm.box(x + fx - 0.002, x + fx + 0.014, -0.03, -0.004, -1.02, -0.985, "bone")

    for side, leg in ((1, d["legL"]), (-1, d["legR"])):
        leg.prism(0, 0, 0.045, -0.42, 0.07, 0.075, 0.055, 0.06, "z_pale_dk", n=6)
        leg.prism(0, 0, -0.41, -0.84, 0.052, 0.056, 0.038, 0.042, "z_pale", n=6)
        leg.front(-0.03, 0.02, -0.72, -0.6, -0.052, "blood")
        leg.box(-0.052, 0.052, -0.17, 0.065, -0.92, -0.83, "z_pale_dk")
        leg.front(-0.035, 0.035, -0.905, -0.87, -0.173, "z_pale")
        leg.front(-0.02, 0.02, -0.885, -0.86, -0.175, "bone")
    return d, 2.04


def monster_brute():
    d = new_skeleton(0.98, 0.60, 0.36, 0.50, 0.16, -0.03)
    b = d["body"]
    b.frustum(0, 0, -0.12, 0.10, 0.52, 0.34, 0.52, 0.34, "z_pants_dk")
    b.frustum(0, 0, 0.07, 0.56, 0.54, 0.35, 0.68, 0.38, "z_olive")
    fy = -0.194
    # butcher's apron: bib, skirt, straps, blood
    b.front(-0.18, 0.18, 0.26, 0.565, fy - 0.002, "z_apron")
    b.front(-0.055, -0.015, 0.55, 0.63, fy - 0.002, "z_apron_dk")
    b.front(0.015, 0.055, 0.55, 0.63, fy - 0.002, "z_apron_dk")
    b.box(-0.215, 0.215, -0.222, -0.183, -0.30, 0.29, "z_apron")
    b.quad((-0.21, -0.222, -0.295), (-0.11, -0.222, -0.295), (-0.15, -0.222, -0.39), (-0.19, -0.222, -0.37), "z_apron")
    b.quad((0.08, -0.222, -0.295), (0.21, -0.222, -0.295), (0.17, -0.222, -0.38), (0.1, -0.222, -0.36), "z_apron")
    b.front(-0.15, 0.02, 0.0, 0.19, -0.225, "blood")
    b.front(-0.13, -0.04, 0.14, 0.25, -0.225, "blood_dk")
    b.front(0.04, 0.17, -0.11, 0.04, -0.225, "blood")
    b.front(0.12, 0.135, -0.27, -0.03, -0.225, "blood_dk")
    b.front(-0.11, -0.095, -0.16, 0.0, -0.225, "blood_dk")
    b.front(0.09, 0.16, 0.30, 0.34, -0.197, "z_apron_dk")
    b.front(-0.17, 0.17, 0.24, 0.265, fy - 0.003, "z_apron_dk")
    # exposed flank / stitches on the side
    b.front(0.18, 0.205, 0.14, 0.42, -0.184, "z_olive_dk")
    b.front(0.184, 0.2, 0.2, 0.36, -0.186, "blood")
    b.back(-0.2, 0.2, 0.12, 0.55, 0.187, "z_olive_dk")
    b.back(-0.05, 0.03, 0.2, 0.32, 0.189, "blood")

    h = d["head"]
    h.box(-0.075, 0.075, -0.06, 0.06, 0.0, 0.08, "z_olive_dk")
    h.box(-0.095, 0.095, -0.095, 0.10, 0.04, 0.30, "z_olive")
    h.box(-0.108, 0.108, -0.112, -0.09, 0.235, 0.282, "z_olive_dk")       # heavy brow
    h.box(-0.108, 0.108, -0.108, 0.07, -0.005, 0.10, "z_olive_dk")         # underbite jaw
    fy = -0.099
    h.front(-0.066, -0.034, 0.202, 0.228, fy, "shadow")
    h.front(0.034, 0.066, 0.202, 0.228, fy, "shadow")
    h.front(-0.06, -0.04, 0.208, 0.222, fy - 0.002, "z_eye_red")
    h.front(0.04, 0.06, 0.208, 0.222, fy - 0.002, "z_eye_red")
    h.front(-0.012, 0.012, 0.168, 0.195, fy, "z_olive_dk")
    h.front(-0.09, 0.088, 0.098, 0.162, fy - 0.001, "shadow")
    h.front(-0.08, 0.08, 0.108, 0.135, fy - 0.002, "blood_dk")
    for x0 in (-0.07, -0.035, 0.0, 0.035):
        h.front(x0, x0 + 0.02, 0.088, 0.126, -0.113, "teeth")            # lower teeth jut up
    for x0 in (-0.05, -0.012, 0.026):
        h.front(x0, x0 + 0.017, 0.142, 0.162, fy - 0.003, "teeth")
    h.front(-0.05, 0.06, 0.02, 0.08, -0.113, "blood")
    h.front(-0.03, 0.03, -0.004, 0.03, -0.113, "blood_dk")
    h.front(-0.07, 0.09, 0.29, 0.305, fy, "blood_dk")
    h.box(0.095, 0.115, -0.02, 0.04, 0.16, 0.22, "z_olive_dk")
    h.box(-0.115, -0.095, -0.02, 0.04, 0.16, 0.22, "z_olive_dk")

    for side, arm in ((1, d["armL"]), (-1, d["armR"])):
        x = 0.02 * side
        arm.box(-0.095 + x, 0.105 + x, -0.09, 0.09, -0.03, 0.095, "z_olive")
        if side == 1:
            arm.prism(x, 0, 0.04, -0.35, 0.108, 0.112, 0.092, 0.098, "z_olive", n=6)
            arm.prism(x, 0, -0.34, -0.63, 0.09, 0.095, 0.076, 0.08, "z_olive_dk", n=6)
            arm.prism(x, 0, -0.49, -0.45, 0.088, 0.092, 0.088, 0.092, "blood", n=6)
            arm.box(x - 0.088, x + 0.088, -0.062, 0.066, -0.775, -0.63, "z_olive_dk")
            arm.front(x - 0.07, x - 0.02, -0.75, -0.66, -0.065, "z_olive")
            arm.front(x + 0.02, x + 0.07, -0.75, -0.66, -0.065, "z_olive")
            arm.front(x - 0.07, x + 0.07, -0.66, -0.63, -0.066, "blood")
        else:
            arm.prism(x, 0, 0.04, -0.34, 0.112, 0.116, 0.098, 0.102, "z_olive", n=6)
            arm.front(x - 0.05, x + 0.02, -0.26, -0.12, -0.108, "blood")
            arm.front(x - 0.02, x + 0.03, -0.24, -0.14, -0.11, "bone")
            arm.prism(x, 0, -0.33, -0.71, 0.098, 0.102, 0.082, 0.086, "z_olive_dk", n=6)
            arm.prism(x, 0, -0.56, -0.53, 0.094, 0.098, 0.094, 0.098, "bone", n=6)
            arm.box(x - 0.092, x + 0.092, -0.064, 0.07, -0.87, -0.71, "z_olive_dk")
            for fx in (-0.075, -0.03, 0.016, 0.055):
                arm.box(x + fx, x + fx + 0.03, -0.055, 0.02, -0.985, -0.865, "z_olive_dk")
                arm.box(x + fx, x + fx + 0.028, -0.05, 0.0, -1.02, -0.98, "bone")
    # bone spikes on the left shoulder
    d["armL"].box(0.02, 0.05, -0.03, 0.0, 0.075, 0.16, "bone")
    d["armL"].box(0.07, 0.095, 0.02, 0.05, 0.075, 0.13, "bone")

    for side, leg in ((1, d["legL"]), (-1, d["legR"])):
        leg.prism(0, 0, 0.05, -0.46, 0.145, 0.15, 0.115, 0.12, "z_pants_dk", n=6)
        leg.prism(0, 0, -0.45, -0.82, 0.11, 0.115, 0.09, 0.095, "z_pants", n=6)
        leg.box(-0.108, 0.108, -0.205, 0.085, -0.95, -0.81, "shadow")
        leg.front(-0.085, 0.085, -0.94, -0.86, -0.208, "steeldk" if False else "steel_dk")
        leg.front(-0.06, 0.06, -0.845, -0.82, -0.207, "z_olive_dk")
    d["legL"].front(-0.05, 0.05, -0.65, -0.56, -0.114, "blood")
    d["legL"].front(-0.02, 0.04, -0.70, -0.6, -0.113, "z_olive_dk")
    d["legR"].front(-0.04, 0.03, -0.52, -0.45, -0.116, "blood_dk")
    return d, 2.05


CHARACTER_SPECS = [
    ("survivor_office", "Office Worker", "survivor", survivor_office),
    ("survivor_nurse", "Nurse", "survivor", survivor_nurse),
    ("survivor_grandma", "Grandma", "survivor", survivor_grandma),
    ("survivor_kid", "Kid", "survivor", survivor_kid),
    ("monster_walker", "The Walker", "monster", monster_walker),
    ("monster_ghoul", "The Ghoul", "monster", monster_ghoul),
    ("monster_brute", "The Brute", "monster", monster_brute),
]


# =========================================================================
#  Blender scene construction (our own collection only)
# =========================================================================
def ensure_palette_materials():
    mats = {}
    for name in PAL_NAMES:
        mname = "CTE_" + name
        mat = bpy.data.materials.get(mname)
        if mat is None:
            mat = bpy.data.materials.new(mname)
            r, g, b = hex_to_rgb(PALETTE[name])
            mat.diffuse_color = (r, g, b, 1.0)
            mat.roughness = 0.85
        mats[name] = mat
    return mats


def reset_collection():
    col = bpy.data.collections.get(COLLECTION_NAME)
    if col is not None:
        for obj in list(col.objects):
            data = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if data is not None and data.users == 0:
                if isinstance(data, bpy.types.Mesh):
                    bpy.data.meshes.remove(data)
        bpy.data.collections.remove(col)
    col = bpy.data.collections.new(COLLECTION_NAME)
    bpy.context.scene.collection.children.link(col)
    return col


def build_blender_objects(collection, mats):
    """Create part objects for every character, laid out in a row."""
    roots = []
    spacing = 1.5
    start_x = -spacing * (len(CHARACTER_SPECS) - 1) / 2
    for ci, (key, label, kind, fn) in enumerate(CHARACTER_SPECS):
        parts, height = fn()
        root = bpy.data.objects.new("CTE_" + key, None)
        root.empty_display_size = 0.2
        root.location = (start_x + ci * spacing, 0, 0)
        collection.objects.link(root)
        objs = {}
        for pname in ("body", "head", "armL", "armR", "legL", "legR"):
            part = parts[pname]
            used = sorted({c for _, c in part.faces})
            mesh = bpy.data.meshes.new(f"CTE_{key}_{pname}_mesh")
            mesh.from_pydata([Vector(v) for v in part.v], [], [list(f) for f, _ in part.faces])
            mesh.update()
            for c in used:
                mesh.materials.append(mats[PAL_NAMES[c]])
            remap = {c: i for i, c in enumerate(used)}
            for poly, (_, c) in zip(mesh.polygons, part.faces):
                poly.material_index = remap[c]
                poly.use_smooth = False
            obj = bpy.data.objects.new(f"CTE_{key}_{pname}", mesh)
            collection.objects.link(obj)
            parent_obj = root if part.parent is None else objs[part.parent]
            obj.parent = parent_obj
            obj.location = Vector(part.pivot)
            objs[pname] = obj
        roots.append(root)
    return roots


# =========================================================================
#  Export to PlayCanvas space
# =========================================================================
def to_pc(v):
    """Blender (x, y, z) -> PlayCanvas (x, z, -y)."""
    return (v[0], v[2], -v[1])


def export_models_js():
    models = {}
    for key, label, kind, fn in CHARACTER_SPECS:
        parts, height = fn()
        order = ["body", "head", "armL", "armR", "legL", "legR"]
        index_of = {name: i for i, name in enumerate(order)}
        out_parts = []
        for pname in order:
            part = parts[pname]
            px, py, pz = to_pc(part.pivot)
            v_flat, c_flat, idx_flat = [], [], []
            for face, color in part.faces:
                base = len(v_flat) // 3
                for vi in face:
                    x, y, z = to_pc(part.v[vi])
                    v_flat.extend((round(x, 3), round(y, 3), round(z, 3)))
                    c_flat.append(color)
                # convex polygon fan
                for k in range(1, len(face) - 1):
                    idx_flat.extend((base, base + k, base + k + 1))
            parent = -1 if part.parent is None else index_of[part.parent]
            out_parts.append({
                "n": pname, "p": parent,
                "o": [round(px, 4), round(py, 4), round(pz, 4)],
                "v": v_flat, "c": c_flat, "i": idx_flat,
            })
        models[key] = {"name": label, "kind": kind, "height": round(height, 2), "parts": out_parts}

    lines = []
    lines.append("// GENERATED by blender/build_models.py -- do not edit by hand.")
    lines.append("// Original low-poly models built in Blender for \"Close the Elevator\".")
    lines.append("// Coordinates are PlayCanvas space (x right, y up, z toward camera);")
    lines.append("// c holds palette indices into PALETTE, i holds triangle indices.")
    lines.append("export const PALETTE = " + json.dumps(PALETTE, separators=(",", ":")) + ";")
    lines.append("export const CHARACTERS = {")
    for key, model in models.items():
        lines.append(f"  {key}: {{")
        lines.append(f"    name: {json.dumps(model['name'])}, kind: {json.dumps(model['kind'])}, height: {model['height']},")
        lines.append("    parts: [")
        for part in model["parts"]:
            lines.append(
                "      { n: " + json.dumps(part["n"]) + f", p: {part['p']}, o: {json.dumps(part['o'], separators=(',', ':'))}, "
                "v: [" + ",".join(f"{x:g}" for x in part["v"]) + "], "
                "c: [" + ",".join(str(x) for x in part["c"]) + "], "
                "i: [" + ",".join(str(x) for x in part["i"]) + "] },"
            )
        lines.append("    ],")
        lines.append("  },")
    lines.append("};")
    lines.append("")
    path = os.path.join(ROOT, "src", "assets", "models.js")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    total_tris = sum(len(p["i"]) // 3 for m in models.values() for p in m["parts"])
    print(f"exported {len(models)} characters, {total_tris} triangles -> {path}")


def render_preview(collection, filename):
    """Workbench contact sheet rendered through a temporary camera."""
    scene = bpy.context.scene
    old_engine = scene.render.engine
    old_cam = scene.camera
    # Hide everything outside our collection (e.g. Blender's default cube)
    # for the preview only.
    hidden = []
    for obj in scene.objects:
        if not obj.name.startswith("CTE_"):
            hidden.append((obj, obj.hide_render))
            obj.hide_render = True
    cam_data = bpy.data.cameras.new("CTE_PreviewCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 10.6
    cam = bpy.data.objects.new("CTE_PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (0.0, -9.0, 0.98)
    cam.rotation_euler = (math.radians(90), 0, 0)
    scene.camera = cam
    scene.render.engine = "BLENDER_WORKBENCH"
    sh = scene.display.shading
    sh.light = "STUDIO"
    sh.color_type = "MATERIAL"
    sh.show_shadows = True
    sh.show_cavity = True
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = filename
    scene.world = scene.world or bpy.data.worlds.new("CTE_PreviewWorld")
    scene.world.color = (0.06, 0.06, 0.08)
    bpy.ops.render.render(write_still=True)
    scene.camera = old_cam
    scene.render.engine = old_engine
    for obj, was_hidden in hidden:
        obj.hide_render = was_hidden
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.cameras.remove(cam_data)
    print("preview written:", filename)


def main(do_render=True):
    os.makedirs(os.path.join(ROOT, ".cache"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "blender"), exist_ok=True)
    mats = ensure_palette_materials()
    col = reset_collection()
    build_blender_objects(col, mats)
    # Export data before any preview-only tweaks.
    export_models_js()
    blend_path = os.path.join(ROOT, "blender", "close_the_elevator.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print("saved", blend_path)
    if do_render:
        try:
            render_preview(col, os.path.join(ROOT, ".cache", "models_preview.png"))
        except Exception as exc:  # preview is a convenience, never fatal
            print("preview render failed:", exc)


main()
