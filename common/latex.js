// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
//
// Symboles, commandes courantes et modèles LaTeX, partagés entre le popup et la
// page d'options.
"use strict";

// --- Palette : paires « caractère affiché, source LaTeX » --------------------

const symbolPairs = (text) => {
  const words = text.trim().split(/\s+/);
  return words.flatMap((char, i) => (i % 2 ? [] : [{ char, latex: words[i + 1] }]));
};

// Le paquet physics redéfinit \div (∇·), \Re et \Im : le signe ÷ est écrit tel
// quel, et les deux autres ne sont pas proposés.
const TEXBIRD_SYMBOLS = [
  {
    id: "Greek", icon: "αβ", symbols: symbolPairs(String.raw`
      α \alpha β \beta γ \gamma δ \delta ϵ \epsilon ε \varepsilon ζ \zeta η \eta θ \theta
      ϑ \vartheta ι \iota κ \kappa λ \lambda μ \mu ν \nu ξ \xi π \pi ρ \rho σ \sigma τ \tau
      υ \upsilon ϕ \phi φ \varphi χ \chi ψ \psi ω \omega Γ \Gamma Δ \Delta Θ \Theta Λ \Lambda
      Ξ \Xi Π \Pi Σ \Sigma Φ \Phi Ψ \Psi Ω \Omega`),
  },
  {
    id: "Operators", icon: "±∑", symbols: symbolPairs(String.raw`
      ± \pm ∓ \mp × \times ÷ \mathbin{÷} ⋅ \cdot ∘ \circ ∙ \bullet ⊕ \oplus ⊗ \otimes
      ⊙ \odot ∧ \wedge ∨ \vee ∩ \cap ∪ \cup ∑ \sum ∏ \prod ∫ \int ∬ \iint ∮ \oint
      ∂ \partial ∇ \nabla † \dagger ⋂ \bigcap ⋃ \bigcup`),
  },
  {
    id: "Relations", icon: "≤≈", symbols: symbolPairs(String.raw`
      ≤ \leq ≥ \geq ≠ \neq ≈ \approx ≡ \equiv ∼ \sim ≃ \simeq ≅ \cong ∝ \propto ≪ \ll ≫ \gg
      ≺ \prec ≻ \succ ∈ \in ∉ \notin ∋ \ni ⊂ \subset ⊆ \subseteq ⊃ \supset ⊇ \supseteq
      ⊥ \perp ∥ \parallel ∣ \mid`),
  },
  {
    id: "Arrows", icon: "→⇔", symbols: symbolPairs(String.raw`
      → \to ← \leftarrow ↔ \leftrightarrow ⇒ \Rightarrow ⇐ \Leftarrow ⇔ \Leftrightarrow
      ↦ \mapsto ⟶ \longrightarrow ⟼ \longmapsto ⟹ \implies ⟺ \iff ↑ \uparrow ↓ \downarrow
      ↗ \nearrow ↘ \searrow ↙ \swarrow ↖ \nwarrow ↪ \hookrightarrow ⇀ \rightharpoonup
      ⇌ \rightleftharpoons`),
  },
  {
    id: "Other", icon: "∞∀", symbols: symbolPairs(String.raw`
      ∞ \infty ∀ \forall ∃ \exists ∄ \nexists ¬ \neg ∅ \emptyset ℕ \mathbb{N} ℤ \mathbb{Z}
      ℚ \mathbb{Q} ℝ \mathbb{R} ℂ \mathbb{C} ℓ \ell ℏ \hbar ℵ \aleph ∠ \angle … \ldots
      ⋯ \cdots ⋮ \vdots ⋱ \ddots ⟨ \langle ⟩ \rangle ⌊ \lfloor ⌋ \rfloor ⌈ \lceil ⌉ \rceil`),
  },
];

// --- Autocomplétion ----------------------------------------------------------

// Commandes avec arguments et leur nombre, puis fonctions : proposées en premier.
const TEXBIRD_COMMAND_ARGS = {
  frac: 2, sqrt: 1, text: 1, mathbb: 1, mathbf: 1, mathcal: 1, mathrm: 1, vec: 1, hat: 1,
  bar: 1, tilde: 1, dot: 1, ddot: 1, overline: 1, underline: 1, dfrac: 2, tfrac: 2, cfrac: 2,
  binom: 2, boldsymbol: 1, mathfrak: 1, mathscr: 1, mathsf: 1, mathit: 1, widehat: 1,
  widetilde: 1, overrightarrow: 1, overbrace: 1, underbrace: 1, overset: 2, underset: 2,
  stackrel: 2, operatorname: 1, textbf: 1, textit: 1, textcolor: 2, color: 1, boxed: 1,
  phantom: 1, cancel: 1, bcancel: 1, xcancel: 1, cancelto: 2, ce: 1, bra: 1, ket: 1, braket: 1,
  substack: 1, xrightarrow: 1, xleftarrow: 1, tag: 1,
};
const TEXBIRD_COMMON_COMMANDS = [
  ...Object.keys(TEXBIRD_COMMAND_ARGS),
  ..."begin left right lim sin cos tan ln log exp min max sup inf det dim ker arcsin arccos arctan sinh cosh tanh quad qquad limits".split(" "),
  ...TEXBIRD_SYMBOLS.flatMap((c) => c.symbols.map((s) => s.latex.slice(1))),
].filter((name) => /^[A-Za-z]+$/.test(name));

const TEXBIRD_COMMON_ENVIRONMENTS = [
  "pmatrix", "cases", "aligned", "bmatrix", "vmatrix", "matrix", "array", "gathered", "align*", "smallmatrix",
];
const TEXBIRD_ENVIRONMENT_ARGS = { array: 1, alignedat: 1, alignat: 1, "alignat*": 1, subarray: 1 };

// --- Modèles -------------------------------------------------------------------
//
// Dans un modèle, « {} » est un champ vide et « #{a} » un champ prérempli avec a.
// « # » n'a pas de sens dans une formule : il ne gêne aucun LaTeX valide.

const TEXBIRD_BUILTIN_TEMPLATES = Object.freeze([
  { id: "Fraction", latex: "\\frac{}{}" },
  { id: "Root", latex: "\\sqrt{}" },
  { id: "Sum", latex: "\\sum_{#{i=1}}^{#{n}} #{}" },
  { id: "Integral", latex: "\\int_{#{a}}^{#{b}} #{f(x)}\\,d#{x}" },
  { id: "Limit", latex: "\\lim_{#{x} \\to #{\\infty}} #{}" },
  { id: "Binomial", latex: "\\binom{#{n}}{#{k}}" },
  { id: "Matrix", latex: "\\begin{pmatrix} #{a} & #{b} \\\\ #{c} & #{d} \\end{pmatrix}" },
  {
    id: "Cases",
    latex: "\\begin{cases} #{x} & \\text{if } #{x \\ge 0} \\\\ #{-x} & \\text{otherwise} \\end{cases}",
  },
  { id: "Aligned", latex: "\\begin{aligned} #{a} &= #{b} \\\\ #{c} &= #{d} \\end{aligned}" },
  { id: "Derivative", latex: "\\frac{\\partial #{f}}{\\partial #{x}}" },
]);

// Position de l'accolade qui ferme celle ouverte en `open`, ou -1.
function closingBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

// Renvoie la source à insérer et la position de ses champs, dans l'ordre.
function parseSnippet(snippet) {
  let text = "";
  const fields = [];
  for (let i = 0; i < snippet.length; i++) {
    const end = snippet.startsWith("#{", i) ? closingBrace(snippet, i + 1) : -1;
    if (end >= 0) {
      const content = snippet.slice(i + 2, end);
      fields.push({ start: text.length, end: text.length + content.length });
      text += content;
      i = end;
    } else if (snippet.startsWith("{}", i)) {
      fields.push({ start: text.length + 1, end: text.length + 1 });
      text += "{}";
      i++;
    } else {
      text += snippet[i];
      if (snippet[i] === "\\" && i + 1 < snippet.length) text += snippet[++i];
    }
  }
  return { text, fields };
}
