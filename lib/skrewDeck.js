// Shared Skrew (سكرو) Card Deck, Modes, Themes & Rules
// Used by both Offline Bot engine and Authoritative 2-6 Player Online Server

export const SKREW_THEMES = {
  classic: {
    id: 'classic',
    nameAr: 'كلاسيك',
    nameEn: 'Classic',
    subAr: 'الكروت الأساسية',
    subEn: 'Original deck',
    surface: '#000000',
    cardBg: '#000000',
    accent: '#ffffff',
    accentSoft: 'rgba(255, 255, 255, 0.24)',
    accentFaint: 'rgba(255, 255, 255, 0.12)',
    glow: 'rgba(255, 255, 255, 0.08)',
    noDoublePenalty: false,
  },
  saheb: {
    id: 'saheb',
    nameAr: 'صاحب صاحبه',
    nameEn: 'Saheb Sahbo',
    subAr: 'خد بس · شوف وبدّل · على كيفك · بينج وبونج',
    subEn: 'Give · See & Swap · Wild · Ping/Pong',
    surface: '#080512',
    cardBg: '#07040f',
    accent: '#b794ff',
    accentSoft: 'rgba(183, 148, 255, 0.34)',
    accentFaint: 'rgba(183, 148, 255, 0.16)',
    glow: 'rgba(139, 92, 246, 0.18)',
    noDoublePenalty: true,
  },
  mesaharaty: {
    id: 'mesaharaty',
    nameAr: 'المسحراتي',
    nameEn: 'Mesaharaty',
    subAr: 'المدفع · الخشاف · المسحراتي',
    subEn: 'Cannon · Khoshaf · Mesaharaty',
    surface: '#120407',
    cardBg: '#0e0305',
    accent: '#f2c464',
    accentSoft: 'rgba(242, 196, 100, 0.36)',
    accentFaint: 'rgba(242, 196, 100, 0.18)',
    glow: 'rgba(153, 27, 45, 0.3)',
    noDoublePenalty: false,
  },
  oscar: {
    id: 'oscar',
    nameAr: 'أوسكار',
    nameEn: 'Oscar',
    subAr: 'البوم · لايف جاكت · صرخة أوسكار',
    subEn: 'Bomb · Life Jacket · Oscar Roar',
    surface: '#0d0a06',
    cardBg: '#0a0805',
    accent: '#d9bc82',
    accentSoft: 'rgba(217, 188, 130, 0.35)',
    accentFaint: 'rgba(217, 188, 130, 0.16)',
    glow: 'rgba(180, 140, 72, 0.17)',
    noDoublePenalty: false,
  },
};

export const SKREW_VARIANT_LIST = ['classic', 'saheb', 'mesaharaty', 'oscar'];

export function normalizeVariant(v) {
  return SKREW_THEMES[v] ? v : 'classic';
}

export const SKREW_CARD_SPECS = [
  // Green cards (pure visual, no text)
  { kind: 'minus1', tier: 'green', value: -1, corner: '-1', matchKey: '-1', copies: 2 },
  { kind: 'screwdriver', tier: 'greenIcon', value: 0, corner: '0', icon: 'screwdriver', matchKey: '0', copies: 4 },

  // Normal numbers 1 - 6
  { kind: 'num1', tier: 'normal', value: 1, corner: '1', matchKey: '1', copies: 4 },
  { kind: 'num2', tier: 'normal', value: 2, corner: '2', matchKey: '2', copies: 4 },
  { kind: 'num3', tier: 'normal', value: 3, corner: '3', matchKey: '3', copies: 4 },
  { kind: 'num4', tier: 'normal', value: 4, corner: '4', matchKey: '4', copies: 4 },
  { kind: 'num5', tier: 'normal', value: 5, corner: '5', matchKey: '5', copies: 4 },
  { kind: 'num6', tier: 'normal', value: 6, corner: '6', matchKey: '6', copies: 4 },

  // Peek cards 7 - 10
  { kind: 'peek7', tier: 'command', value: 7, corner: '7', icon: 'eyeSelf', label: 'بص في ورقتك', smallLabel: true, action: 'peek_self', matchKey: '7', copies: 4 },
  { kind: 'peek8', tier: 'command', value: 8, corner: '8', icon: 'eyeSelf', label: 'بص في ورقتك', smallLabel: true, action: 'peek_self', matchKey: '8', copies: 4 },
  { kind: 'peek9', tier: 'command', value: 9, corner: '9', icon: 'eyeOpp', label: 'بص في ورقة غيرك', smallLabel: true, action: 'peek_opp', matchKey: '9', copies: 4 },
  { kind: 'peek10', tier: 'command', value: 10, corner: '10', icon: 'eyeOpp', label: 'بص في ورقة غيرك', smallLabel: true, action: 'peek_opp', matchKey: '10', copies: 4 },

  // Classic Command cards (value 10)
  { kind: 'basra', tier: 'command', value: 10, corner: '10', icon: 'basra', label: 'بصرة', action: 'basra', matchKey: 'basra', copies: 4 },
  { kind: 'swap', tier: 'command', value: 10, corner: '10', icon: 'swap', label: 'خد وهات', action: 'swap', matchKey: 'swap', copies: 4 },
  { kind: 'around', tier: 'command', value: 10, corner: '10', icon: 'around', label: 'كعب داير', action: 'around', matchKey: 'around', copies: 4 },

  // Red heavy cards (pure visual, no text)
  { kind: 'plus20', tier: 'red', value: 20, corner: '+20', matchKey: '+20', copies: 2 },
  { kind: 'redScrew', tier: 'redIcon', value: 25, corner: '25', icon: 'screwFull', matchKey: '25', copies: 2 },
];

export const SKREW_EXPANSION_SPECS = {
  saheb: [
    {
      kind: 'giveOnly',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'giveOnly',
      label: 'خد بس',
      action: 'give_only',
      matchKey: 'giveOnly',
      copies: 2,
      isExpansion: true,
      infoAr: 'بتلبّس أي خصم كارت من عندك (مقفول) من غير ما تاخد منه أي حاجة — ورقك يقل كارت وورقه يزيد كارت.',
      infoEn: 'Give any 1 of your cards face-down to an opponent without taking one back (-1 card for you, +1 for them).',
    },
    {
      kind: 'seeSwap',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'seeSwap',
      label: 'شوف وبدّل',
      action: 'see_swap',
      matchKey: 'seeSwap',
      copies: 2,
      isExpansion: true,
      infoAr: 'بتشوف كارت عند أي خصم؛ لو عجبك بتبدّله بكارت من عندك، ولو معجبكش تقدر تبدّله بكارت عند لاعب تاني أو تسيبه.',
      infoEn: 'Peek an opponent’s card; swap it with one of your cards, or swap it with another opponent’s card, or leave it.',
    },
    {
      kind: 'wildcard',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'wildcard',
      label: 'على كيفك',
      action: 'wildcard',
      matchKey: 'wildcard',
      copies: 2,
      isExpansion: true,
      infoAr: 'جوكر الأوامر — اختار أي أمر من أوامر اللعبة (بص في ورقتك، بص في ورقة غيرك، بصرة، خد وهات، خد بس، كعب داير، شوف وبدّل) ونفّذه فوراً.',
      infoEn: 'Command wildcard — choose any command power in the game and trigger it immediately.',
    },
    {
      kind: 'ping',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'ping',
      label: 'بينج',
      action: 'skip_next',
      matchKey: 'pingpong',
      copies: 2,
      isExpansion: true,
      infoAr: 'بيفوّت دور الخصم اللي بعدك على طول — في 2 ضد 2 الدور بيروح لصاحبك في الفريق، وفي 1 ضد 1 بتلعب دور إضافي!',
      infoEn: 'Skips the next opponent’s turn — passes play straight to your teammate in 2v2, or grants you an extra turn in 1v1.',
    },
    {
      kind: 'pong',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'pong',
      label: 'بونج',
      action: 'skip_next',
      matchKey: 'pingpong',
      copies: 2,
      isExpansion: true,
      infoAr: 'بيفوّت دور الخصم اللي بعدك على طول — في 2 ضد 2 الدور بيروح لصاحبك في الفريق، وفي 1 ضد 1 بتلعب دور إضافي!',
      infoEn: 'Skips the next opponent’s turn — passes play straight to your teammate in 2v2, or grants you an extra turn in 1v1.',
    },
  ],

  mesaharaty: [
    {
      kind: 'cannon',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'cannon',
      label: 'المدفع',
      action: 'cannon',
      matchKey: 'cannon',
      copies: 3,
      isExpansion: true,
      infoAr: 'بتختار خصم وتخليه يكشف ورقه كله قدام الجميع لحد آخر الجولة! ولو حد عمل معاه «خد وهات» الكارت اللي اتاخد منه بيفضل مكشوف عنده.',
      infoEn: 'Pick an opponent to expose their entire hand face-up until round end. Any card swapped off them stays face-up!',
    },
    {
      kind: 'khoshaf',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'khoshaf',
      label: 'الخشاف',
      action: 'khoshaf',
      matchKey: 'khoshaf',
      copies: 3,
      isExpansion: true,
      infoAr: 'بتسحب 4 كروت من كومة السحب تشوفهم لوحدك، وتختار أحلى كارت فيهم تلعبه، والـ 3 الباقيين بيرجعوا تحت الكومة.',
      infoEn: 'Privately draw 4 cards from the deck, pick the best 1 to play (swap or discard), and return the other 3 to the bottom.',
    },
    {
      kind: 'mesaharaty',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'mesaharatyDrum',
      label: 'المسحراتي',
      action: 'mesaharaty',
      matchKey: 'mesaharaty',
      copies: 3,
      isExpansion: true,
      infoAr: 'لما ترميه كله إجباري بيكشف ورقه في اللحظة والتو وتنتهي الجولة فوراً وتتحسب النقاط من غير دور أخير لحد!',
      infoEn: 'Discard to force everyone to reveal their hands immediately — ends the round on the spot with no final turns!',
    },
  ],

  oscar: [
    {
      kind: 'boom',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'boom',
      label: 'البوم',
      action: 'boom',
      matchKey: 'boom',
      copies: 3,
      frame: 'oscar',
      isExpansion: true,
      infoAr: 'لغم! لو رميته بيفرقع فيك لوحدك: كل اللعيبة التانيين بيبصّروا (يرموا كارت من عندهم) إلا أنت اللي رميته.',
      infoEn: 'Landmine! When discarded, it blows up on you: every OTHER player gets to discard 1 card from their hand while you don’t.',
    },
    {
      kind: 'lifeJacket',
      tier: 'command',
      value: 0,
      corner: 'MIN',
      smallCorner: true,
      icon: 'lifeJacket',
      label: 'لايف جاكت',
      action: null,
      matchKey: 'lifeJacket',
      copies: 3,
      frame: 'oscar',
      isDynamicMin: true,
      isExpansion: true,
      infoAr: 'احتفظ بيه جوه ورقك! آخر الجولة بياخد نفس قيمة أقل كارت موجود في إيدك (لو أقل كارت -1 يبقى -1، ولو 20 يبقى 20 عليك!).',
      infoEn: 'Keep it in your hand! At scoring, it copies the exact value of your lowest other card (e.g., -1 becomes -1, 20 becomes 20!).',
    },
    {
      kind: 'oscarRoar',
      tier: 'command',
      value: 10,
      corner: '10',
      icon: 'oscarRoar',
      label: 'صرخة أوسكار',
      smallLabel: true,
      action: 'oscar_roar',
      matchKey: 'oscarRoar',
      copies: 3,
      frame: 'oscar',
      isExpansion: true,
      infoAr: 'بتلم كل الكروت اللي مع اللعيبة واللي على الأرض وتفنّطها وتعيد توزيع الجولة من أول وجديد (حتى لو ورقك كان جامد!).',
      infoEn: 'Sweeps all hands and discard back into the deck, reshuffles, and deals a brand-new 4-card round from scratch!',
    },
  ],
};

// Fast lookup map for card explanations (used by the (i) info button)
export const SKREW_CARD_INFO = {};
for (const list of Object.values(SKREW_EXPANSION_SPECS)) {
  for (const spec of list) {
    SKREW_CARD_INFO[spec.kind] = {
      kind: spec.kind,
      label: spec.label,
      corner: spec.corner,
      value: spec.value,
      icon: spec.icon,
      isDynamicMin: Boolean(spec.isDynamicMin),
      infoAr: spec.infoAr,
      infoEn: spec.infoEn,
    };
  }
}

export function createShuffledSkrewDeck(variantOrRng = 'classic', maybeRng = Math.random) {
  let variant = 'classic';
  let rng = maybeRng;
  if (typeof variantOrRng === 'function') {
    rng = variantOrRng;
  } else {
    variant = normalizeVariant(variantOrRng);
  }

  const extra = SKREW_EXPANSION_SPECS[variant] || [];
  const allSpecs = [...SKREW_CARD_SPECS, ...extra];

  const deck = [];
  let seq = 1;
  for (const spec of allSpecs) {
    for (let i = 0; i < spec.copies; i++) {
      deck.push({
        uid: `sk_${seq++}_${spec.kind}`,
        kind: spec.kind,
        tier: spec.tier,
        value: spec.value,
        corner: spec.corner,
        smallCorner: Boolean(spec.smallCorner),
        icon: spec.icon || null,
        label: spec.label || null,
        smallLabel: Boolean(spec.smallLabel),
        action: spec.action || null,
        matchKey: spec.matchKey,
        frame: spec.frame || null,
        isExpansion: Boolean(spec.isExpansion),
        isDynamicMin: Boolean(spec.isDynamicMin),
      });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// Computes authentic hand score including Oscar's dynamic Life Jacket ("لايف جاكت")
export function handScore(cards) {
  const list = (cards || []).filter(Boolean);
  if (list.length === 0) return 0;

  const fixed = list.filter((c) => !c.isDynamicMin);
  const dynamicCount = list.length - fixed.length;
  const fixedSum = fixed.reduce((sum, c) => sum + (Number(c.value) || 0), 0);
  if (dynamicCount === 0) return fixedSum;

  const minVal = fixed.length > 0 ? Math.min(...fixed.map((c) => Number(c.value) || 0)) : 0;
  return fixedSum + dynamicCount * minVal;
}

// Authentic Basra match check: exact matchKey OR Red Screw (25) burns Green Screwdriver (0)!
export function canBasraMatch(card, topDiscard) {
  if (!card || !topDiscard) return false;
  if (card.matchKey === topDiscard.matchKey) return true;
  if (card.matchKey === '25' && topDiscard.matchKey === '0') return true;
  return false;
}
