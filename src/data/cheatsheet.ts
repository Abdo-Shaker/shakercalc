export interface CheatCategory {
  id: string;
  title: string;
  items: {
    name: string;
    formula: string;
    note?: string;
    insertTemplate?: string;
  }[];
}

export const CHEAT_SHEET: CheatCategory[] = [
  {
    id: 'trig',
    title: 'Trigonometry',
    items: [
      { name: 'Pythagorean Identity', formula: 'sin²(θ) + cos²(θ) = 1' },
      { name: 'Tangent & Secant', formula: '1 + tan²(θ) = sec²(θ)' },
      { name: 'Double Angle (sin)', formula: 'sin(2θ) = 2·sin(θ)·cos(θ)' },
      { name: 'Double Angle (cos)', formula: 'cos(2θ) = cos²(θ) − sin²(θ) = 2cos²(θ) − 1' },
      { name: 'Law of Sines', formula: 'a / sin(A) = b / sin(B) = c / sin(C)' },
      { name: 'Law of Cosines', formula: 'c² = a² + b² − 2ab·cos(C)' },
      { name: 'Exact Angles (30°, 45°, 60°)', formula: 'sin: 1/2, √2/2, √3/2  |  cos: √3/2, √2/2, 1/2' },
    ],
  },
  {
    id: 'calculus',
    title: 'Calculus (d/dx & ∫)',
    items: [
      { name: 'Power Rule (Derivative)', formula: 'd/dx (xⁿ) = n·xⁿ⁻¹' },
      { name: 'Power Rule (Integral)', formula: '∫ xⁿ dx = xⁿ⁺¹/(n+1) + C  (n ≠ −1)' },
      { name: 'Exponential & Log', formula: 'd/dx (eˣ) = eˣ   |   d/dx (ln x) = 1/x' },
      { name: 'Trig Derivatives', formula: 'd/dx (sin x) = cos x   |   d/dx (cos x) = −sin x' },
      { name: 'Chain Rule', formula: 'd/dx f(g(x)) = f′(g(x)) · g′(x)' },
      { name: 'Integration by Parts', formula: '∫ u dv = u·v − ∫ v du' },
      { name: 'Quadratic Formula', formula: 'x = (−b ± √(b² − 4ac)) / (2a)', note: 'Use MODE 5 (EQN) → 3' },
    ],
  },
  {
    id: 'complex',
    title: 'Complex & Vectors',
    items: [
      { name: "Euler's Formula", formula: 'e^(iθ) = cos(θ) + i·sin(θ) = 1∠θ' },
      { name: 'Polar Conversion', formula: 'r = √(a² + b²),   θ = arg(a + bi)' },
      { name: 'Dot Product', formula: 'A · B = |A||B|cos(θ) = AxBx + AyBy + AzBz' },
      { name: 'Cross Product Magnitude', formula: '|A × B| = |A||B|sin(θ)' },
      { name: '2×2 Determinant', formula: 'det([a,b; c,d]) = a·d − b·c' },
    ],
  },
  {
    id: 'stats',
    title: 'Statistics & Probability',
    items: [
      { name: 'Sample Mean', formula: 'x̄ = (Σ xᵢ) / n' },
      { name: 'Population Std Dev (σx)', formula: 'σx = √( Σ(xᵢ − x̄)² / n )' },
      { name: 'Sample Std Dev (sx)', formula: 'sx = √( Σ(xᵢ − x̄)² / (n − 1) )' },
      { name: 'Permutations (nPr)', formula: 'nPr = n! / (n − r)!' },
      { name: 'Combinations (nCr)', formula: 'nCr = n! / (r!(n − r)!)' },
      { name: 'Standard Normal Z-Score', formula: 't = (x − x̄) / σx', note: 'Use STAT → Distr for P(t), Q(t), R(t)' },
    ],
  },
  {
    id: 'casio_tips',
    title: 'Casio fx-991ES PLUS Shortcuts',
    items: [
      { name: 'Exact ↔ Decimal', formula: 'Press S⇔D to toggle √3/2 ↔ 0.8660254' },
      { name: 'Mixed ↔ Improper Fraction', formula: 'SHIFT + S⇔D toggles a b/c ↔ d/c' },
      { name: 'SOLVE Equation', formula: 'Type expr with X, ALPHA CALC (=), then SHIFT CALC (SOLVE)' },
      { name: 'Store to Variable', formula: 'SHIFT RCL (STO) + A–F, X, Y, M' },
      { name: 'Engineering Notation', formula: 'ENG shifts exponent by ×10³; SHIFT ENG shifts ×10⁻³' },
      { name: 'Touchscreen Pro Tip', formula: 'Tap directly inside any fraction/root box, or long-press any key for its SHIFT action!' },
    ],
  },
];
