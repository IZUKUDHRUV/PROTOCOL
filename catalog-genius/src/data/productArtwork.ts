function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg.trim())}`;
}

export const ARTWORK = {
  // 1. Sony WH-1000XM5 Headphones
  headphonesFront: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <defs>
        <linearGradient id="bg1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f1f5f9"/>
          <stop offset="100%" stop-color="#e2e8f0"/>
        </linearGradient>
        <linearGradient id="navy" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1e293b"/>
          <stop offset="100%" stop-color="#0f172a"/>
        </linearGradient>
      </defs>
      <rect width="600" height="450" fill="url(#bg1)"/>
      <ellipse cx="300" cy="390" rx="150" ry="22" fill="#cbd5e1" opacity="0.7"/>
      <path d="M180 235 C180 115, 420 115, 420 235" fill="none" stroke="url(#navy)" stroke-width="26" stroke-linecap="round"/>
      <path d="M200 235 C200 135, 400 135, 400 235" fill="none" stroke="#334155" stroke-width="6" stroke-linecap="round"/>
      <rect x="166" y="218" width="22" height="58" rx="10" fill="#475569"/>
      <rect x="412" y="218" width="22" height="58" rx="10" fill="#475569"/>
      <ellipse cx="182" cy="295" rx="44" ry="68" fill="url(#navy)" stroke="#334155" stroke-width="3"/>
      <ellipse cx="195" cy="295" rx="22" ry="52" fill="#0f172a"/>
      <ellipse cx="418" cy="295" rx="44" ry="68" fill="url(#navy)" stroke="#334155" stroke-width="3"/>
      <ellipse cx="405" cy="295" rx="22" ry="52" fill="#0f172a"/>
      <text x="172" y="280" fill="#94a3b8" font-family="sans-serif" font-size="11" font-weight="700" letter-spacing="1.5" transform="rotate(-90 172 280)">SONY</text>
      <text x="434" y="262" fill="#94a3b8" font-family="sans-serif" font-size="11" font-weight="700" letter-spacing="1.5" transform="rotate(90 434 262)">SONY</text>
      <rect x="24" y="22" width="142" height="28" rx="14" fill="#ffffff" opacity="0.9"/>
      <text x="38" y="40" fill="#334155" font-family="sans-serif" font-size="12" font-weight="600">Natural Desk Light</text>
    </svg>
  `),
  headphonesBox: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#f8fafc"/>
      <rect x="130" y="65" width="340" height="320" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="160" y="95" width="280" height="175" rx="8" fill="#f1f5f9"/>
      <text x="180" y="130" fill="#0f172a" font-family="sans-serif" font-size="22" font-weight="800" letter-spacing="2">SONY</text>
      <text x="180" y="156" fill="#475569" font-family="sans-serif" font-size="14" font-weight="600">WH-1000XM5 • Midnight Blue</text>
      <text x="180" y="182" fill="#64748b" font-family="sans-serif" font-size="12">Wireless Noise Canceling Stereo Headset</text>
      <rect x="180" y="205" width="110" height="24" rx="4" fill="#0f172a"/>
      <text x="190" y="221" fill="#ffffff" font-family="sans-serif" font-size="11" font-weight="600">30h Battery • LDAC</text>
      <rect x="160" y="290" width="280" height="68" rx="6" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5"/>
      <g fill="#0f172a">
        <rect x="180" y="305" width="3" height="32"/><rect x="186" y="305" width="1" height="32"/><rect x="190" y="305" width="4" height="32"/>
        <rect x="198" y="305" width="2" height="32"/><rect x="203" y="305" width="5" height="32"/><rect x="212" y="305" width="2" height="32"/>
        <rect x="217" y="305" width="3" height="32"/><rect x="224" y="305" width="1" height="32"/><rect x="229" y="305" width="4" height="32"/>
        <rect x="237" y="305" width="2" height="32"/><rect x="242" y="305" width="3" height="32"/><rect x="249" y="305" width="2" height="32"/>
      </g>
      <text x="275" y="320" fill="#0f172a" font-family="monospace" font-size="12" font-weight="600">S/N: S01-6049218-B</text>
      <text x="275" y="340" fill="#64748b" font-family="monospace" font-size="11">UPC 027242923232</text>
    </svg>
  `),

  // 2. Vintage Hermes Silk Scarf
  scarfFull: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#faf7f2"/>
      <rect x="115" y="35" width="370" height="370" rx="6" fill="#fffbeb" stroke="#b45309" stroke-width="10"/>
      <rect x="135" y="55" width="330" height="330" fill="none" stroke="#92400e" stroke-width="2" stroke-dasharray="6 4"/>
      <circle cx="300" cy="220" r="105" fill="#fef3c7" stroke="#d97706" stroke-width="4"/>
      <circle cx="300" cy="220" r="78" fill="none" stroke="#7c2d12" stroke-width="2"/>
      <path d="M225 220 C260 155, 340 155, 375 220 C340 285, 260 285, 225 220 Z" fill="#fde68a" stroke="#9a3412" stroke-width="2.5"/>
      <circle cx="300" cy="220" r="24" fill="#9a3412"/>
      <text x="300" y="362" text-anchor="middle" fill="#78350f" font-family="Georgia, serif" font-size="16" font-weight="700" letter-spacing="2">BRIDES de GALA</text>
      <rect x="24" y="22" width="160" height="28" rx="14" fill="#ffffff" opacity="0.92"/>
      <text x="38" y="40" fill="#475569" font-family="sans-serif" font-size="12" font-weight="600">90cm Silk Twill Flatlay</text>
    </svg>
  `),
  scarfTag: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#f5efe6"/>
      <path d="M80 90 Q300 110 520 80 L520 390 L80 390 Z" fill="#fef3c7" stroke="#d97706" stroke-width="8"/>
      <rect x="205" y="160" width="190" height="120" rx="4" fill="#3b2f2f"/>
      <text x="300" y="205" text-anchor="middle" fill="#e7d7c1" font-family="sans-serif" font-size="14" font-weight="700" letter-spacing="1.5">MADE IN FRANCE</text>
      <text x="300" y="232" text-anchor="middle" fill="#cbd5e1" font-family="sans-serif" font-size="12">100% SOIE / SILK</text>
      <text x="300" y="256" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="10">DRY CLEAN ONLY</text>
      <circle cx="300" cy="220" r="95" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-dasharray="8 6"/>
      <rect x="195" y="310" width="210" height="32" rx="16" fill="#fef3c7" stroke="#f59e0b" stroke-width="1.5"/>
      <text x="300" y="330" text-anchor="middle" fill="#92400e" font-family="sans-serif" font-size="12" font-weight="700">Macro: Slight soft focus on weave</text>
    </svg>
  `),

  // 3. High Risk Luxury Crossbody Bag
  bagStockLike: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#ffffff"/>
      <path d="M220 140 C220 65, 380 65, 380 140" fill="none" stroke="#ca8a04" stroke-width="8"/>
      <rect x="170" y="140" width="260" height="195" rx="18" fill="#18181b"/>
      <path d="M170 190 L300 245 L430 190" fill="#27272a" stroke="#3f3f46" stroke-width="2"/>
      <rect x="278" y="228" width="44" height="32" rx="6" fill="#eab308"/>
      <text x="300" y="295" text-anchor="middle" fill="#d4d4d8" font-family="serif" font-size="13" letter-spacing="3">PARIS</text>
      <rect x="24" y="22" width="185" height="28" rx="14" fill="#fef2f2" stroke="#fecaca"/>
      <text x="38" y="40" fill="#991b1b" font-family="sans-serif" font-size="12" font-weight="600">Pure White Studio Cutout</text>
    </svg>
  `),
  bagStamp: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#27272a"/>
      <rect x="130" y="100" width="340" height="250" rx="12" fill="#18181b" stroke="#52525b" stroke-width="2"/>
      <path d="M130 145 L470 145" stroke="#a16207" stroke-width="3" stroke-dasharray="10 8"/>
      <text x="300" y="210" text-anchor="middle" fill="#eab308" font-family="sans-serif" font-size="22" font-weight="400" letter-spacing="5">MAISON LUXE</text>
      <text x="300" y="246" text-anchor="middle" fill="#a1a1aa" font-family="monospace" font-size="15" letter-spacing="3">MADE IN ITALY</text>
      <text x="300" y="295" text-anchor="middle" fill="#71717a" font-family="monospace" font-size="14">SN: 8821-009-X</text>
      <rect x="155" y="315" width="290" height="30" rx="15" fill="#7f1d1d" opacity="0.92"/>
      <text x="300" y="334" text-anchor="middle" fill="#fecaca" font-family="sans-serif" font-size="12" font-weight="700">Irregular kerning &amp; uneven stitch spacing</text>
    </svg>
  `),

  // 4. Patagonia Fleece
  fleeceFront: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#f1f5f9"/>
      <path d="M210 95 L255 75 L345 75 L390 95 L455 170 L420 205 L385 165 L385 375 L215 375 L215 165 L180 205 L145 170 Z" fill="#475569" stroke="#334155" stroke-width="3"/>
      <rect x="275" y="75" width="50" height="32" rx="4" fill="#334155"/>
      <line x1="300" y1="107" x2="300" y2="215" stroke="#cbd5e1" stroke-width="5"/>
      <rect x="328" y="175" width="38" height="16" rx="3" fill="#1e293b"/>
      <rect x="332" y="180" width="30" height="3" fill="#f97316"/>
      <rect x="332" y="185" width="30" height="3" fill="#38bdf8"/>
      <rect x="24" y="22" width="160" height="28" rx="14" fill="#ffffff" opacity="0.9"/>
      <text x="38" y="40" fill="#334155" font-family="sans-serif" font-size="12" font-weight="600">Heathered Knit Fleece</text>
    </svg>
  `),
  fleeceTag: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#e2e8f0"/>
      <rect x="190" y="95" width="220" height="260" rx="8" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="215" y="120" width="170" height="46" rx="4" fill="#1e293b"/>
      <text x="300" y="148" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="18" font-weight="800">patagonia</text>
      <text x="300" y="200" text-anchor="middle" fill="#0f172a" font-family="monospace" font-size="14" font-weight="700">STY25522FA23</text>
      <text x="300" y="226" text-anchor="middle" fill="#475569" font-family="sans-serif" font-size="13">MEN'S L • STONEWASH</text>
      <text x="300" y="256" text-anchor="middle" fill="#64748b" font-family="sans-serif" font-size="12">100% RECYCLED POLYESTER</text>
      <text x="300" y="286" text-anchor="middle" fill="#64748b" font-family="monospace" font-size="11">RN#51884 • MADE IN SRI LANKA</text>
      <rect x="225" y="310" width="150" height="24" rx="12" fill="#ecfdf5" stroke="#a7f3d0"/>
      <text x="300" y="326" text-anchor="middle" fill="#065f46" font-family="sans-serif" font-size="11" font-weight="700">Crisp Woven Care Tag</text>
    </svg>
  `),

  // 5. AirPods Pro 2nd Gen Sealed Box
  earbudsBox: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#f1f5f9"/>
      <rect x="175" y="65" width="250" height="320" rx="16" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="175" y="65" width="250" height="320" rx="16" fill="none" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4 4"/>
      <circle cx="265" cy="195" r="32" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="255" y="220" width="18" height="65" rx="9" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>
      <circle cx="335" cy="195" r="32" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="327" y="220" width="18" height="65" rx="9" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>
      <text x="300" y="330" text-anchor="middle" fill="#0f172a" font-family="sans-serif" font-size="16" font-weight="700">AirPods Pro (2nd gen)</text>
      <rect x="175" y="65" width="250" height="320" rx="16" fill="#38bdf8" opacity="0.06"/>
      <line x1="175" y1="230" x2="425" y2="230" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="3 3"/>
      <rect x="170" y="346" width="260" height="28" rx="14" fill="#fffbeb" stroke="#fcd34d"/>
      <text x="300" y="364" text-anchor="middle" fill="#92400e" font-family="sans-serif" font-size="11" font-weight="700">Shrink-wrap seam detected on pull-tab box</text>
    </svg>
  `),
};
