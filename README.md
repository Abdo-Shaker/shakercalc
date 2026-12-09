# ShakerCalc — Casio fx-991ES PLUS for Android

A full-featured Casio **fx-991ES PLUS** scientific calculator built for Android using **React + TypeScript + Vite + Capacitor**, with **Natural-V.P.A.M.** exact symbolic math, switchable themes, interactive 2D graphing, persistent history, saved formulas, and an offline reference sheet.

## Features Included

### Complete Casio fx-991ES PLUS Feature Set
- **Natural-V.P.A.M. (`MthIO`) & `LineIO`**: Stacked fractions, mixed fractions (`ab/c` ↔ `d/c`), nested radicals (`√`, `³√`, `ⁿ√`), exact simplified surds (e.g. `sin(60°) = √3/2`, `√8 + √2 = 3√2`), exact `π` multiples, and `S⇔D` exact-to-decimal toggle.
- **All 8 Casio Modes (`MODE`)**:
  1. `COMP`: Arithmetic, trig/inverse/hyperbolic (`hyp`), `log`/`ln`/`log_a(b)`, `!`, `%`, `nPr`/`nCr`, `Pol(`/`Rec(`, sexagesimal `° ′ ″`, `ENG`/`←ENG`, `FIX`/`SCI`/`NORM`, `Ran#`/`RanInt#`, `CALC`, `SOLVE` (Newton-Raphson), definite integral `∫`, numerical derivative `d/dx`, `Σ`, `Π`, and variables `A–F, X, Y, M`, `STO`/`RCL`, `M+`/`M−`, `Ans`/`PreAns`.
  2. `CMPLX`: `a+bi` and `r∠θ`, `Conjg`, `arg`, `Abs`, `▶r∠θ`, `▶a+bi`, complex powers & negative square roots.
  3. `STAT`: `1-VAR` and 7 regression models (`A+BX`, `_+CX²`, `ln X`, `e^X`, `A·B^X`, `A·X^B`, `1/X`), optional `Freq` column, `Sum`/`Var`/`MinMax`/`Reg`/`Distr` (`P`, `Q`, `R`, `t`).
  4. `BASE-N`: 32-bit signed two's complement `DEC`, `HEX`, `BIN`, `OCT` with `and`, `or`, `xor`, `xnor`, `Not(`, `Neg(` and base prefixes (`d, h, b, o`).
  5. `EQN`: `2×2` and `3×3` linear systems, Quadratic (real/complex roots + vertex), and Cubic equations.
  6. `MATRIX`: `MatA`, `MatB`, `MatC`, `MatAns` up to `3×3`, `det`, `Trn`, inverse `M⁻¹`, scalar & matrix arithmetic.
  7. `TABLE`: `f(X)` and `g(X)` table generator across `Start`/`End`/`Step`, CSV export, and direct link to Grapher.
  8. `VECTOR`: `VctA`, `VctB`, `VctC`, `VctAns` (2D & 3D), dot product (`•`), cross product (`×`), `Abs`.
- **All 40 Scientific Constants (`CONST 01–40`)** and **All 40 Metric Conversions (`CONV 01–40`)**.

### Touch Upgrades & Extra Features
- **Tap-to-place cursor** directly inside any fraction, root, exponent, or integral limit box.
- **Long-press any key** for its yellow `SHIFT` function (with haptic feedback).
- **3 Switchable Themes**: Classic Casio Silver/LCD, OLED Dark, and Modern Light.
- **2D Function Grapher (`Graph`)**: Pan, pinch-zoom, trace crosshair, roots, extrema, and `f(X)=g(X)` intersections (supports landscape rotation).
- **Persistent History & Saved Formulas (`Hist`)**: Search calculations, tap to reuse/edit, pin reusable formulas, export history CSV or LaTeX.
- **Offline Cheat Sheet & Searchable CONST/CONV (`Ref`)**: Formula reference + copy expression/result as LaTeX.

---

## How to Build the Android `.apk` on the Cloud (GitHub Actions)

Because GitHub's cloud runners already have Java 21, Gradle, and the Android SDK pre-installed, you don't need to download ~1.2 GB of Android tools on your PC:

1. Create a free GitHub account (if you don't have one) at <https://github.com>.
2. Generate a **Personal Access Token (Classic)** with `repo` and `workflow` permissions checked:
   <https://github.com/settings/tokens/new?scopes=repo,workflow>
3. In this folder, open PowerShell and run:
   ```powershell
   node upload-to-github.mjs
   ```
   Paste your token when prompted (it uploads only the ~300 KB of source files—skipping `node_modules` and `dist`—creates the repository, and triggers the cloud build).
4. Open the **Actions** link printed by the script (`https://github.com/<your-username>/shakercalc/actions`).
5. Wait ~2–3 minutes for **Build ShakerCalc Android APK** to turn green, click into the run, scroll down to **Artifacts**, and download **ShakerCalc-APK** (unzip it to get `ShakerCalc.apk`).

---

## How to Install `ShakerCalc.apk` on Your Android Phone

1. **Get `ShakerCalc.apk` onto your phone**:
   - **Option A (Easiest on phone):** Open the GitHub Actions page directly in Chrome on your phone, download **ShakerCalc-APK**, and extract the `.zip` in your phone's **Files** app to get `ShakerCalc.apk`.
   - **Option B (From PC):** Download on your PC, upload `ShakerCalc.apk` to **Google Drive** (or send via USB cable / Nearby Share), then download it on your phone.
2. **Tap `ShakerCalc.apk`** in your phone's Files / Downloads app.
3. If Android asks *"For your security, your phone is not allowed to install unknown apps from this source"*:
   - Tap **Settings** on the prompt → toggle **Allow from this source** ON → press Back.
4. Tap **Install** (if Play Protect prompts because it's your own custom app, tap **More details → Install anyway**).
5. **ShakerCalc** will appear on your home screen with its dark-silver `+` button icon!

---

## Local Development Commands
```powershell
npm test       # Run Vitest math engine tests
npm run build  # Type-check & build production bundle
```
