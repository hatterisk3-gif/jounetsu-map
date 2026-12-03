/**
 * 情熱MAP 経営判断・四柱推命バランス診断エンジン
 * - 年柱・月柱・日柱（節入り基準）＋蔵干・通変星・五行バランス算出
 * - 実務4領域の診断：適材適所 / 摩擦コスト（相性・指示法）/ 攻め守りサイクル / 自前vs手放す領域
 * - 採用・面接診断：会社とのエネルギー噛み合い方 / 面接で聞くべき3つの質問 / 入社後接し方
 */
(function (global) {
  'use strict';

  var ELEMENTS = ['木', '火', '土', '金', '水'];

  var STEMS = [
    { index: 0, char: '甲', reading: 'きのえ', element: '木', polarity: '陽', title: '大樹（開拓・リーダー型）', trait: '真っ直ぐ目標へ伸びる推進力と独立心。新規事業や現場の牽引に強い。' },
    { index: 1, char: '乙', reading: 'きのと', element: '木', polarity: '陰', title: '草花（協調・粘り型）', trait: '環境への適応力と柔らかい調整力。チームや取引先との継続関係に強い。' },
    { index: 2, char: '丙', reading: 'ひのえ', element: '火', polarity: '陽', title: '太陽（発信・推進型）', trait: '周囲を照らし勢いをつけるムードメーカー。広報・販路開拓・士気向上に強い。' },
    { index: 3, char: '丁', reading: 'ひのと', element: '火', polarity: '陰', title: '灯火（集中・緻密型）', trait: '一点を深く照らす洞察と職人魂。品質改善や丁寧な顧客対応に強い。' },
    { index: 4, char: '戊', reading: 'つちのえ', element: '土', polarity: '陽', title: '山岳（包容・基盤型）', trait: 'どっしりと構え周囲に安心感を与える要。組織の安定と人材の受け皿に強い。' },
    { index: 5, char: '己', reading: 'つちのと', element: '土', polarity: '陰', title: '田園（育成・実務型）', trait: '細やかな配慮で人を育て実りを積む実務家。現場の下支えと定着に強い。' },
    { index: 6, char: '庚', reading: 'かのえ', element: '金', polarity: '陽', title: '鋼鉄（決断・実行型）', trait: '迷わず切り拓きルールを貫く突破力。業務改善やコスト・採算管理に強い。' },
    { index: 7, char: '辛', reading: 'かのと', element: '金', polarity: '陰', title: '宝石（審美・精度型）', trait: '妥協のない精度とブランド感覚。検品・数値チェック・品質基準の維持に強い。' },
    { index: 8, char: '壬', reading: 'みずのえ', element: '水', polarity: '陽', title: '大河（構想・変革型）', trait: '大きな流れを読み枠組みを変える発想力。仕組み化・全体設計・自動化に強い。' },
    { index: 9, char: '癸', reading: 'みずのと', element: '水', polarity: '陰', title: '雨露（分析・参謀型）', trait: '静かに浸透し細部を見抜く知性。データ分析・マニュアル化・裏方参謀に強い。' }
  ];

  // 蔵干は代表本気（mainStemIndex）＋季節余気/中気
  var BRANCHES = [
    { index: 0, char: '子', reading: 'ね', element: '水', polarity: '陽', mainStemIndex: 9, season: '冬' },
    { index: 1, char: '丑', reading: 'うし', element: '土', polarity: '陰', mainStemIndex: 5, season: '冬' },
    { index: 2, char: '寅', reading: 'とら', element: '木', polarity: '陽', mainStemIndex: 0, season: '春' },
    { index: 3, char: '卯', reading: 'う', element: '木', polarity: '陰', mainStemIndex: 1, season: '春' },
    { index: 4, char: '辰', reading: 'たつ', element: '土', polarity: '陽', mainStemIndex: 4, season: '春' },
    { index: 5, char: '巳', reading: 'み', element: '火', polarity: '陰', mainStemIndex: 2, season: '夏' },
    { index: 6, char: '午', reading: 'うま', element: '火', polarity: '陽', mainStemIndex: 3, season: '夏' },
    { index: 7, char: '未', reading: 'ひつじ', element: '土', polarity: '陰', mainStemIndex: 5, season: '夏' },
    { index: 8, char: '申', reading: 'さる', element: '金', polarity: '陽', mainStemIndex: 6, season: '秋' },
    { index: 9, char: '酉', reading: 'とり', element: '金', polarity: '陰', mainStemIndex: 7, season: '秋' },
    { index: 10, char: '戌', reading: 'いぬ', element: '土', polarity: '陽', mainStemIndex: 4, season: '秋' },
    { index: 11, char: '亥', reading: 'い', element: '水', polarity: '陰', mainStemIndex: 8, season: '冬' }
  ];

  // 12節気（各月の節入り日算出用定数）: index 0=1月小寒 .. 11=12月大雪
  var SOLAR_TERM_C20 = [6.11, 4.6295, 6.3826, 5.59, 6.318, 6.5, 7.928, 8.35, 8.44, 9.098, 8.218, 7.9];
  var SOLAR_TERM_C21 = [5.4055, 3.87, 5.63, 4.81, 5.52, 5.678, 7.108, 7.5, 7.646, 8.318, 7.438, 7.18];
  var MONTH_BRANCH_BY_SOLAR_IDX = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0];

  var TEN_GOD_PROFILES = {
    '比肩': {
      group: '自立',
      attack: 22, defense: 6, system: 10,
      strength: '自分の裁量で黙々と目標を達成する自己完結力',
      watchOut: '細かい干渉が増えると反発・離脱しやすい',
      instruction: '「やり方は任せるので、○日までにこの状態にしてほしい」とゴールと裁量を渡す',
      ngApproach: '手順を1から10まで細かく監視し、同じ指示を繰り返す',
      motivation: '自分の判断で改善・達成できたと実感できる環境'
    },
    '劫財': {
      group: '自立',
      attack: 26, defense: 4, system: 8,
      strength: '目標や競合を意識したときの圧倒的な推進・巻き込み力',
      watchOut: '納得感のない指示や単純作業だけの環境で不満が溜まりやすい',
      instruction: '「これを達成したらチームがどう助かるか」と大義や高い目標を共有して任せる',
      ngApproach: '意図を説明せず「とにかく言われた通りやって」と抑え込む',
      motivation: '数字やミッションなど明確な勝ち筋を追える役割'
    },
    '食神': {
      group: '表現',
      attack: 16, defense: 14, system: 10,
      strength: '現場の空気を和らげ、無理なく安定したペースで成果を出す力',
      watchOut: '強いプレッシャーや殺伐とした空気でパフォーマンスが落ちる',
      instruction: 'ポジティブな労いを先に伝え、具体的な優先順位を1〜2点に絞って伝える',
      ngApproach: '感情的な叱責や、常に緊迫感を煽る詰め方',
      motivation: '楽しく工夫でき、仲間から感謝される温かい現場'
    },
    '傷官': {
      group: '表現',
      attack: 14, defense: 12, system: 24,
      strength: '違和感・ムダに即座に気づき、品質や仕組みを研ぎ澄ます力',
      watchOut: '非効率や矛盾を放置されるとストレスが溜まり摩擦を生みやすい',
      instruction: '「なぜこの基準なのか」の論理を伝え、改善アイデアの提案役として尊重する',
      ngApproach: '前例主義で意見を頭ごなしに否定する',
      motivation: 'こだわりや工夫が品質・効率化に直結する場面'
    },
    '偏財': {
      group: '財',
      attack: 24, defense: 8, system: 12,
      strength: '人脈・顧客・現場を広く回し、臨機応変に成果をつなぐ機動力',
      watchOut: '単調なルーチンや細かい事務チェックの連続でミスが増えやすい',
      instruction: '人との連携やスピード感が活きる仕事を任せ、細かい集計は仕組みで補助する',
      ngApproach: '孤立した単調作業に長時間固定する',
      motivation: '多様な人や案件に関わり「助かった」と喜ばれること'
    },
    '正財': {
      group: '財',
      attack: 8, defense: 24, system: 16,
      strength: '数値・原価・手順をコツコツ正確に積み上げロスを防ぐ堅実さ',
      watchOut: '頻繁な方針転換や曖昧な予算・期限に強い不安を覚える',
      instruction: '数値基準・チェックリスト・明確な期限を文書や画面で共有して依頼する',
      ngApproach: '「適当にいい感じで」と曖昧なまま丸投げする',
      motivation: '地道な管理が数字や黒字につながっている実感'
    },
    '偏官': {
      group: '官',
      attack: 26, defense: 10, system: 10,
      strength: '緊急時や現場の最前線で即断即決し、スピードで突破する行動力',
      watchOut: '机上の長話や優柔不断な会議でエネルギーを消耗する',
      instruction: '結論ファースト・短く端的に伝え、現場のリーダー役・急ぎ案件を任せる',
      ngApproach: '結論のない長い説明や、責任の所在が曖昧な指示',
      motivation: '任された現場をスピード感を持って回し切ること'
    },
    '正官': {
      group: '官',
      attack: 10, defense: 26, system: 14,
      strength: 'ルール・納期・安全品質を忠実に守り、組織の信用を維持する力',
      watchOut: 'ルール破りが放置される環境や、急な無茶振りに強いストレスを感じる',
      instruction: '正しい手順・役割分担・公式なルールを明示し、誠実に期待を伝える',
      ngApproach: '約束や基準をなし崩しにしたり、公私混同の判断をする',
      motivation: '秩序ある職場で信頼され、着実に成果を積み上げること'
    },
    '偏印': {
      group: '印',
      attack: 10, defense: 8, system: 26,
      strength: '既存の枠にとらわれず新しい手法やIT・自動化を取り入れる企画力',
      watchOut: '型通りの単純反復だけを強いられると飽きや離職につながりやすい',
      instruction: '「もっとラクに自動化・改善できないか」と課題設計や新手法の検証を任せる',
      ngApproach: '理由のない「昔からのやり方」を強制する',
      motivation: '工夫・研究・新しい仕組みづくりに知的好奇心を使えること'
    },
    '印綬': {
      group: '印',
      attack: 6, defense: 20, system: 22,
      strength: '背景を理解して体系化し、マニュアル整備や後輩育成につなげる力',
      watchOut: '根拠のない精神論や、考える時間のない突貫工事に弱い',
      instruction: '背景と目的を丁寧に説明し、知見の整理・マニュアル化・教育役を任せる',
      ngApproach: '理由を省いて高圧的に即答・即動だけを迫る',
      motivation: '学びを体系化してチーム全体の底上げに貢献すること'
    }
  };

  var DOMAIN_INFO = {
    '木': {
      domain: '新規開拓・成長推進',
      selfMsg: '新しい販路・作物・施策をスピード感を持って立ち上げる力が組織の武器です。',
      outsourceMsg: '新規開拓や企画推進のエネルギーが不足気味。外部パートナーや推進役人材の補強が有効です。',
      actionSelf: '新商品テスト・販路拡大・攻めの提案を内製で主導する',
      actionDelegate: '営業代行・展示会連携・推進担当の採用で突破口を作る'
    },
    '火': {
      domain: '発信・現場熱量・瞬発力',
      selfMsg: '現場のモチベーションや対外的なアピール力・決断の速さが強みです。',
      outsourceMsg: '広報・発信や短期決戦の熱量が不足しやすい構造です。外注やスポット支援が効果的です。',
      actionSelf: '直売・SNS発信・繁忙期の現場指揮を自社の顔として回す',
      actionDelegate: 'PR制作・デザイン・スポット繁忙応援を外部に委ねる'
    },
    '土': {
      domain: '人材育成・信頼・品質安定',
      selfMsg: '現場の受け皿・定着率・取引先との長期信頼を育む土台が安定しています。',
      outsourceMsg: 'チーム間のクッション役や教育体制の安定性が手薄になりがち。受け入れ手順の明文化が必要です。',
      actionSelf: 'OJT・品質の安定運用・顧客との継続フォローを内製する',
      actionDelegate: '採用・労務管理・定型教育は外部社労士や動画マニュアルで補う'
    },
    '金': {
      domain: '規律・原価管理・締める力',
      selfMsg: 'コスト意識・ルール遵守・検品精度で利益率を守る力が組織内に備わっています。',
      outsourceMsg: '「締める力（原価・経費チェック・規律）」が弱く、見えないロスや出費が膨らみやすい傾向です。',
      actionSelf: '歩留まり管理・原価チェック・品質基準の最終確認を自社で握る',
      actionDelegate: '記帳・税務・原価監査・チェック自動化ツールを外部/システムに任せる'
    },
    '水': {
      domain: '仕組み化・IT自動化・戦略分析',
      selfMsg: 'データ分析・システム化・業務フロー設計によって少人数で回す力があります。',
      outsourceMsg: '仕組み化・IT化・数値分析のエネルギーが不足気味。気合でカバーせずシステム導入を優先すべき領域です。',
      actionSelf: 'データ分析・生産計画設計・社内システム改善を自社の中核にする',
      actionDelegate: 'IT自動化ツール・外部コンサル・定型事務のアウトソースを積極活用する'
    }
  };

  var ELEMENT_COLORS = {
    '木': '#16a34a',
    '火': '#dc2626',
    '土': '#ca8a04',
    '金': '#475569',
    '水': '#2563eb'
  };

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function parseYmd(raw) {
    var s = String(raw || '').trim().replace(/\//g, '-');
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    var y = parseInt(m[1], 10);
    var mo = parseInt(m[2], 10);
    var d = parseInt(m[3], 10);
    if (!isFinite(y) || !isFinite(mo) || !isFinite(d)) return null;
    if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== mo || dt.getUTCDate() !== d) return null;
    return { y: y, m: mo, d: d, ymd: y + '-' + pad2(mo) + '-' + pad2(d) };
  }

  /**
   * 指定年・月(1..12)の節入り日（1月=小寒, 2月=立春, ... 12月=大雪）を返す
   */
  function getSolarTermDay(year, month) {
    var idx = month - 1;
    var is21 = year >= 2000;
    var base = is21 ? 2000 : 1900;
    var c = is21 ? SOLAR_TERM_C21[idx] : SOLAR_TERM_C20[idx];
    var dy = year - base;
    var leapAdj = month <= 2 ? Math.floor((dy - 1) / 4) : Math.floor(dy / 4);
    var day = Math.floor(c + 0.2422 * dy - leapAdj);
    if (day < 1) day = 1;
    if (day > 28) day = 28;
    return day;
  }

  function getTenGod(dayStemIdx, targetStemIdx) {
    var dmEl = Math.floor(dayStemIdx / 2);
    var dmPol = dayStemIdx % 2;
    var tsEl = Math.floor(targetStemIdx / 2);
    var tsPol = targetStemIdx % 2;
    var rel = (tsEl - dmEl + 5) % 5;
    var samePol = dmPol === tsPol;
    if (rel === 0) return samePol ? '比肩' : '劫財';
    if (rel === 1) return samePol ? '食神' : '傷官';
    if (rel === 2) return samePol ? '偏財' : '正財';
    if (rel === 3) return samePol ? '偏官' : '正官';
    return samePol ? '偏印' : '印綬';
  }

  function formatPillar(stemIdx, branchIdx) {
    var st = STEMS[((stemIdx % 10) + 10) % 10];
    var br = BRANCHES[((branchIdx % 12) + 12) % 12];
    return {
      stemIndex: st.index,
      branchIndex: br.index,
      stem: st.char,
      branch: br.char,
      kanshi: st.char + br.char,
      stemElement: st.element,
      branchElement: br.element,
      polarity: st.polarity
    };
  }

  function normalizePercentages(weightsMap) {
    var raw = {};
    var sum = 0;
    ELEMENTS.forEach(function (el) {
      var v = Math.max(0, Number(weightsMap[el]) || 0);
      raw[el] = v;
      sum += v;
    });
    if (sum <= 0) {
      return { '木': 20, '火': 20, '土': 20, '金': 20, '水': 20 };
    }
    var exact = {};
    var floored = {};
    var remainders = [];
    var totalFloored = 0;
    ELEMENTS.forEach(function (el) {
      exact[el] = (raw[el] / sum) * 100;
      floored[el] = Math.floor(exact[el]);
      totalFloored += floored[el];
      remainders.push({ el: el, rem: exact[el] - floored[el] });
    });
    remainders.sort(function (a, b) { return b.rem - a.rem; });
    var diff = 100 - totalFloored;
    for (var i = 0; i < diff; i++) {
      floored[remainders[i % remainders.length].el] += 1;
    }
    return floored;
  }

  /**
   * 四柱推命（年柱・月柱・日柱）と五行・通変星を算出
   */
  function calcPillars(ymdStr) {
    var parsed = parseYmd(ymdStr);
    if (!parsed) return null;
    var y = parsed.y;
    var m = parsed.m;
    var d = parsed.d;

    // 1. 年柱（立春基準）
    var risshunDay = getSolarTermDay(y, 2);
    var solarYear = (m < 2 || (m === 2 && d < risshunDay)) ? (y - 1) : y;
    var yearStemIdx = ((solarYear - 4) % 10 + 10) % 10;
    var yearBranchIdx = ((solarYear - 4) % 12 + 12) % 12;

    // 2. 月柱（12節入り基準 + 五虎遁元法）
    var setsuDay = getSolarTermDay(y, m);
    var solarMonthIdx = m - 1;
    if (d < setsuDay) {
      solarMonthIdx = (solarMonthIdx - 1 + 12) % 12;
    }
    var monthBranchIdx = MONTH_BRANCH_BY_SOLAR_IDX[solarMonthIdx];
    var yinStemIdx = ((yearStemIdx % 5) * 2 + 2) % 10;
    var monthOffsetFromYin = (monthBranchIdx - 2 + 12) % 12;
    var monthStemIdx = (yinStemIdx + monthOffsetFromYin) % 10;

    // 3. 日柱（2000-01-01 = 戊午 = 54 基準）
    var refUtc = Date.UTC(2000, 0, 1);
    var targetUtc = Date.UTC(y, m - 1, d);
    var dayDiff = Math.round((targetUtc - refUtc) / 86400000);
    var dayCycle = ((54 + dayDiff) % 60 + 60) % 60;
    var dayStemIdx = dayCycle % 10;
    var dayBranchIdx = dayCycle % 12;

    var yearPillar = formatPillar(yearStemIdx, yearBranchIdx);
    var monthPillar = formatPillar(monthStemIdx, monthBranchIdx);
    var dayPillar = formatPillar(dayStemIdx, dayBranchIdx);

    // 4. 五行カウント（6文字×1.0 + 3柱の蔵干本気×0.5、月令強調+0.5）
    var weights = { '木': 0, '火': 0, '土': 0, '金': 0, '水': 0 };
    var counts = { '木': 0, '火': 0, '土': 0, '金': 0, '水': 0 };
    [yearPillar, monthPillar, dayPillar].forEach(function (p, idx) {
      weights[p.stemElement] += 1.0;
      weights[p.branchElement] += 1.0;
      counts[p.stemElement] += 1;
      counts[p.branchElement] += 1;
      var zokanStem = STEMS[BRANCHES[p.branchIndex].mainStemIndex];
      weights[zokanStem.element] += (idx === 1 ? 1.0 : 0.5);
    });
    var percentages = normalizePercentages(weights);

    // 5. 通変星
    var yearTenGod = getTenGod(dayStemIdx, yearStemIdx);
    var monthTenGod = getTenGod(dayStemIdx, monthStemIdx);
    var centerStemIdx = BRANCHES[monthBranchIdx].mainStemIndex;
    var centerTenGod = getTenGod(dayStemIdx, centerStemIdx);
    var dayBranchTenGod = getTenGod(dayStemIdx, BRANCHES[dayBranchIdx].mainStemIndex);

    var dayMaster = STEMS[dayStemIdx];
    var sortedEls = ELEMENTS.slice().sort(function (a, b) { return percentages[b] - percentages[a]; });

    return {
      birthDate: parsed.ymd,
      year: yearPillar,
      month: monthPillar,
      day: dayPillar,
      dayMaster: dayMaster,
      tenGods: {
        year: yearTenGod,
        month: monthTenGod,
        center: centerTenGod,
        dayBranch: dayBranchTenGod
      },
      fiveElements: {
        counts: counts,
        weights: weights,
        percentages: percentages,
        strongest: sortedEls[0],
        secondStrongest: sortedEls[1],
        weakest: sortedEls[sortedEls.length - 1],
        secondWeakest: sortedEls[sortedEls.length - 2]
      }
    };
  }

  function clampScore(n) {
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  /**
   * 1. 適材適所＆指示・離職防止プロファイル
   */
  function analyzeWorkAptitude(meishiki) {
    if (!meishiki) return null;
    var pct = meishiki.fiveElements.percentages;
    var center = meishiki.tenGods.center;
    var monthTg = meishiki.tenGods.month;
    var centerProf = TEN_GOD_PROFILES[center] || TEN_GOD_PROFILES['比肩'];
    var monthProf = TEN_GOD_PROFILES[monthTg] || TEN_GOD_PROFILES['比肩'];

    // 五行ベース＋通変星ベースで3役割をスコアリング
    var attackRaw = (pct['木'] * 0.48 + pct['火'] * 0.45 + pct['金'] * 0.15) + centerProf.attack * 1.45 + monthProf.attack * 0.65;
    var defenseRaw = (pct['土'] * 0.45 + pct['金'] * 0.40 + pct['木'] * 0.10) + centerProf.defense * 1.45 + monthProf.defense * 0.65;
    var systemRaw = (pct['水'] * 0.52 + pct['金'] * 0.28 + pct['土'] * 0.15) + centerProf.system * 1.45 + monthProf.system * 0.65;

    // 見やすい 35〜98 レンジへ正規化
    var attack = clampScore(25 + attackRaw * 0.92);
    var defense = clampScore(25 + defenseRaw * 0.92);
    var system = clampScore(25 + systemRaw * 0.92);

    var roles = [
      { key: 'attack', label: '攻めの作業・推進', score: attack, desc: '新規着手・スピード突破・現場牽引・対外折衝' },
      { key: 'defense', label: '守りの管理・品質', score: defense, desc: '品質維持・数値/原価管理・安全・ルール定着' },
      { key: 'system', label: '仕組み化・改善', score: system, desc: '手順標準化・ムダ削減・IT自動化・課題分析' }
    ].sort(function (a, b) { return b.score - a.score; });

    var primary = roles[0];
    var secondary = roles[1];

    return {
      attack: attack,
      defense: defense,
      system: system,
      primaryRoleKey: primary.key,
      primaryRole: primary.label,
      secondaryRole: secondary.label,
      centerTenGod: center,
      monthTenGod: monthTg,
      dayMasterTitle: meishiki.dayMaster.title,
      strengths: [
        centerProf.strength,
        monthProf.strength !== centerProf.strength ? monthProf.strength : meishiki.dayMaster.trait
      ],
      watchOuts: [
        centerProf.watchOut,
        '苦手領域（' + roles[2].label + '）ばかりを単独で長期担当すると手戻りや疲労が蓄積しやすい'
      ],
      instructionStyle: centerProf.instruction,
      ngApproach: centerProf.ngApproach,
      motivationSwitch: centerProf.motivation
    };
  }

  function isElementGenerating(fromEl, toEl) {
    var i1 = ELEMENTS.indexOf(fromEl);
    var i2 = ELEMENTS.indexOf(toEl);
    return (i1 + 1) % 5 === i2;
  }

  function isElementControlling(fromEl, toEl) {
    var i1 = ELEMENTS.indexOf(fromEl);
    var i2 = ELEMENTS.indexOf(toEl);
    return (i1 + 2) % 5 === i2;
  }

  /**
   * 2. 二者間のエネルギー相性・摩擦コスト診断
   */
  function analyzePairCompatibility(mA, mB) {
    if (!mA || !mB) return null;
    var sA = mA.day.stemIndex;
    var sB = mB.day.stemIndex;
    var bA = mA.day.branchIndex;
    var bB = mB.day.branchIndex;
    var elA = mA.dayMaster.element;
    var elB = mB.dayMaster.element;

    var score = 68;
    var relations = [];

    // 干合: |sA - sB| === 5
    if (Math.abs(sA - sB) === 5) {
      score += 18;
      relations.push('日干が干合（強い引き合い・補完関係）');
    }

    // 支合: (bA + bB) % 12 === 1
    if ((bA + bB) % 12 === 1) {
      score += 12;
      relations.push('日支が支合（実務の呼吸が合いやすい）');
    }

    // 三合: (bA - bB) % 4 === 0 && bA !== bB
    if (bA !== bB && ((bA - bB + 12) % 4 === 0)) {
      score += 9;
      relations.push('日支が三合（同じ目標へ向かう協調性）');
    }

    // 冲: |bA - bB| === 6
    if (Math.abs(bA - bB) === 6) {
      score -= 14;
      relations.push('日支が冲（スピード感や進め方で衝突しやすい）');
    }

    // 五行関係
    if (elA === elB) {
      score += 5;
      relations.push('同じ五行（' + elA + '）で価値観が共有しやすい');
    } else if (isElementGenerating(elA, elB) || isElementGenerating(elB, elA)) {
      score += 11;
      relations.push('五行が相生（一方が他方を自然に支え伸ばす関係）');
    } else if (isElementControlling(elA, elB) || isElementControlling(elB, elA)) {
      score -= 7;
      relations.push('五行が相剋（視点の違いから摩擦が起きやすいが、相互チェックには有効）');
    }

    // 弱い五行を相手が補っているかボーナス
    if (mB.fiveElements.percentages[mA.fiveElements.weakest] >= 22) {
      score += 6;
      relations.push('不足しがちな「' + mA.fiveElements.weakest + '」を相手が補完');
    }

    score = clampScore(Math.max(32, Math.min(98, score)));

    var grade = score >= 80 ? '◎' : (score >= 62 ? '○' : '△');
    var label = score >= 80 ? '高シナジー（自然連携）' : (score >= 62 ? '標準安定（役割分担で良化）' : '要注意（配置・指示の工夫必須）');

    var summary = '';
    var frictionRisk = '';
    var teamAdvice = '';

    if (score >= 80) {
      summary = '互いの強みが自然に噛み合い、余計な説明コストをかけずに現場が回りやすい組み合わせです。';
      frictionRisk = '慣れ合いによりチェックが甘くなることだけ注意。';
      teamAdvice = '同じ班・プロジェクトや引き継ぎペアに配置すると定着と生産性が上がります。';
    } else if (score >= 62) {
      summary = '大きな衝突は起きにくいですが、仕事の優先順位（スピード重視か丁寧さ重視か）に違いが出ます。';
      frictionRisk = '「言わなくても分かるだろう」を前提にすると認識ズレが発生しやすい。';
      teamAdvice = '担当工程の前半・後半や「攻め／守り」の境界線を明確にして組ませると力を発揮します。';
    } else {
      summary = 'エネルギーの方向性がぶつかりやすく、同じ現場に長時間密着させると摩擦コスト（離職・手戻り）が増えやすい組み合わせです。';
      frictionRisk = '指導や指摘が「人格否定」や「足を引っ張られた」と受け取られやすい傾向。';
      teamAdvice = '直接の上下指導や同室作業は避け、間に別メンバーを挟むか拠点・工程を分けて強みだけを活かしてください。';
    }

    return {
      score: score,
      grade: grade,
      label: label,
      relations: relations,
      summary: summary,
      frictionRisk: frictionRisk,
      teamAdvice: teamAdvice
    };
  }

  /**
   * 3. 会社全体バランス＆「自前で一点集中 vs 手放す領域」診断
   */
  function analyzeOrgBalance(companyMeishiki, memberMeishikis, financialSummary) {
    var list = [];
    if (companyMeishiki) list.push({ weight: 2.0, m: companyMeishiki });
    (Array.isArray(memberMeishikis) ? memberMeishikis : []).forEach(function (m) {
      if (m) list.push({ weight: 1.0, m: m });
    });

    var totals = { '木': 0, '火': 0, '土': 0, '金': 0, '水': 0 };
    var weightSum = 0;
    list.forEach(function (item) {
      ELEMENTS.forEach(function (el) {
        totals[el] += item.m.fiveElements.percentages[el] * item.weight;
      });
      weightSum += item.weight;
    });

    var orgPct = weightSum > 0 ? normalizePercentages(totals) : { '木': 20, '火': 20, '土': 20, '金': 20, '水': 20 };

    var ranked = ELEMENTS.map(function (el) {
      var info = DOMAIN_INFO[el];
      return {
        element: el,
        pct: orgPct[el],
        color: ELEMENT_COLORS[el],
        domain: info.domain,
        selfMsg: info.selfMsg,
        outsourceMsg: info.outsourceMsg,
        actionSelf: info.actionSelf,
        actionDelegate: info.actionDelegate
      };
    }).sort(function (a, b) { return b.pct - a.pct; });

    var focusDomains = ranked.slice(0, 2);
    var outsourceDomains = ranked.slice(-2).reverse();

    var fin = financialSummary || {};
    var margin = Number(fin.profitMargin);
    var laborRatio = Number(fin.laborRatio);
    var outsourceRatio = Number(fin.outsourceRatio);
    var financialInsights = [];

    if (isFinite(margin)) {
      if (margin < 10) {
        financialInsights.push('現在の利益率は ' + margin.toFixed(1) + '% と薄利傾向です。弱い領域（' + outsourceDomains[0].domain + '）を気合で内製するより、利益が出ている得意領域（' + focusDomains[0].domain + '）への集中とロス削減が急務です。');
      } else if (margin >= 20) {
        financialInsights.push('利益率は ' + margin.toFixed(1) + '% と健全です。強い領域（' + focusDomains[0].domain + '）で稼いだ余力を、不足領域（' + outsourceDomains[0].domain + '）の外注・自動化へ再投資するとさらに伸びます。');
      } else {
        financialInsights.push('利益率は ' + margin.toFixed(1) + '% です。得意領域の単価・稼働率を保ちつつ、手戻りや外注費の重複を削ることで20%超えを狙えます。');
      }
    }
    if (isFinite(laborRatio) && laborRatio > 40) {
      financialInsights.push('売上に対する人件費率が ' + laborRatio.toFixed(1) + '% と高めです。適材適所の再配置と「仕組み化（マニュアル・ツール）」で1人あたり生産性を高める局面です。');
    }
    if (isFinite(outsourceRatio) && outsourceRatio > 15) {
      financialInsights.push('外注費率が ' + outsourceRatio.toFixed(1) + '% です。自社の強み（' + focusDomains[0].element + '・' + focusDomains[1].element + '）に該当する工程まで外注していないか見直してください。');
    }

    return {
      orgElements: orgPct,
      rankedDomains: ranked,
      focusDomains: focusDomains,
      outsourceDomains: outsourceDomains,
      financialInsights: financialInsights,
      sampleCount: list.length,
      memberCountWithBirth: (Array.isArray(memberMeishikis) ? memberMeishikis.filter(Boolean).length : 0)
    };
  }

  /**
   * 干支サイクルの攻め・守りスコア算出
   */
  function scoreYearMonthEnergy(baseMeishiki, targetStemIdx, targetBranchIdx) {
    if (!baseMeishiki) {
      return { attack: 50, defense: 50, tenGod: '比肩', branchTenGod: '比肩', bonus: 0 };
    }
    var dayStem = baseMeishiki.day.stemIndex;
    var dayBranch = baseMeishiki.day.branchIndex;
    var stemTg = getTenGod(dayStem, targetStemIdx);
    var branchTg = getTenGod(dayStem, BRANCHES[targetBranchIdx].mainStemIndex);
    var p1 = TEN_GOD_PROFILES[stemTg] || TEN_GOD_PROFILES['比肩'];
    var p2 = TEN_GOD_PROFILES[branchTg] || TEN_GOD_PROFILES['比肩'];

    var bonus = 0;
    if (Math.abs(dayStem - targetStemIdx) === 5) bonus += 10;
    if ((dayBranch + targetBranchIdx) % 12 === 1) bonus += 8;
    if (Math.abs(dayBranch - targetBranchIdx) === 6) bonus -= 12;

    var attack = clampScore(25 + p1.attack * 1.3 + p2.attack * 1.1 + bonus);
    var defense = clampScore(25 + p1.defense * 1.2 + p2.defense * 1.1 + p2.system * 0.6 - (bonus < 0 ? bonus * 0.5 : 0));

    return {
      attack: attack,
      defense: defense,
      tenGod: stemTg,
      branchTenGod: branchTg,
      bonus: bonus
    };
  }

  function buildCycleAdvice(mode, tenGod, isClash) {
    if (mode === '攻め・アクセル期') {
      return {
        theme: '設備投資・販路拡大・新商品投入の好機',
        actions: 'テスト済み施策の拡大、新規顧客開拓、主力分野への設備・採用投資に踏み切る時期です。'
      };
    }
    if (mode === '守り・足場固め期') {
      return {
        theme: isClash ? '変化・想定外に備える保守と経費見直し期' : 'マニュアル整備・システム化・人材育成期',
        actions: '無理な拡大や大型固定投資は控え、原価削減・マニュアル化・業務システム整備・教育にリソースを振ってください。'
      };
    }
    return {
      theme: '選別と仕組み化のバランス運用期（' + tenGod + '）',
      actions: '利益率の高い主力だけを残し、不採算の整理と現場オペレーションの定着を並行させる時期です。'
    };
  }

  /**
   * 4. 「攻め」と「守り」の投資タイミングサイクル（月次12ヶ月・年次5年）
   */
  function analyzeCycleTimeline(companyMeishiki, ceoMeishiki, baseYear, baseMonth) {
    var y = parseInt(baseYear, 10) || new Date().getFullYear();
    var m = parseInt(baseMonth, 10) || (new Date().getMonth() + 1);
    var primary = companyMeishiki || ceoMeishiki;

    // 12ヶ月（指定年の1月〜12月、各月15日節入り後の干支で判定）
    var monthlyForecasts = [];
    for (var mo = 1; mo <= 12; mo++) {
      var refPillars = calcPillars(y + '-' + pad2(mo) + '-15');
      var compRes = scoreYearMonthEnergy(primary, refPillars.month.stemIndex, refPillars.month.branchIndex);
      var ceoRes = ceoMeishiki ? scoreYearMonthEnergy(ceoMeishiki, refPillars.month.stemIndex, refPillars.month.branchIndex) : null;
      var attack = ceoRes ? Math.round(compRes.attack * 0.6 + ceoRes.attack * 0.4) : compRes.attack;
      var defense = ceoRes ? Math.round(compRes.defense * 0.6 + ceoRes.defense * 0.4) : compRes.defense;
      var diff = attack - defense;
      var mode = diff >= 8 ? '攻め・アクセル期' : (diff <= -6 || compRes.bonus < 0 ? '守り・足場固め期' : 'バランス・選別期');
      var adv = buildCycleAdvice(mode, compRes.tenGod, compRes.bonus < 0);

      monthlyForecasts.push({
        ym: y + '-' + pad2(mo),
        month: mo,
        kanshi: refPillars.month.kanshi,
        tenGod: compRes.tenGod,
        attackScore: attack,
        defenseScore: defense,
        mode: mode,
        theme: adv.theme,
        actions: adv.actions,
        isCurrent: mo === m
      });
    }

    // 5年（y-1 〜 y+3）
    var yearlyForecasts = [];
    for (var yr = y - 1; yr <= y + 3; yr++) {
      var yPillars = calcPillars(yr + '-06-15');
      var yc = scoreYearMonthEnergy(primary, yPillars.year.stemIndex, yPillars.year.branchIndex);
      var yceo = ceoMeishiki ? scoreYearMonthEnergy(ceoMeishiki, yPillars.year.stemIndex, yPillars.year.branchIndex) : null;
      var yAtk = yceo ? Math.round(yc.attack * 0.6 + yceo.attack * 0.4) : yc.attack;
      var yDef = yceo ? Math.round(yc.defense * 0.6 + yceo.defense * 0.4) : yc.defense;
      var yDiff = yAtk - yDef;
      var yMode = yDiff >= 8 ? '攻め・アクセル期' : (yDiff <= -6 || yc.bonus < 0 ? '守り・足場固め期' : 'バランス・選別期');
      var yAdv = buildCycleAdvice(yMode, yc.tenGod, yc.bonus < 0);

      yearlyForecasts.push({
        year: yr,
        kanshi: yPillars.year.kanshi,
        tenGod: yc.tenGod,
        attackScore: yAtk,
        defenseScore: yDef,
        mode: yMode,
        theme: yAdv.theme,
        actions: yAdv.actions,
        isCurrent: yr === y
      });
    }

    var currentMonthItem = monthlyForecasts[m - 1] || monthlyForecasts[0];
    var currentYearItem = yearlyForecasts[1] || yearlyForecasts[0];

    return {
      baseYear: y,
      baseMonth: m,
      hasBaseMeishiki: !!primary,
      monthlyForecasts: monthlyForecasts,
      yearlyForecasts: yearlyForecasts,
      currentMonthItem: currentMonthItem,
      currentYearItem: currentYearItem
    };
  }

  /**
   * 5. 採用・面接診断：
   *   (1) 会社とのエネルギーの噛み合い方
   *   (2) 面接で聞くべき3つの質問
   *   (3) 入社後に活かすための接し方
   */
  function diagnoseCandidate(companyMeishiki, candidateMeishiki, existingMembers) {
    if (!candidateMeishiki) return null;
    var candApt = analyzeWorkAptitude(candidateMeishiki);
    var comp = companyMeishiki;

    // 1. 会社とのエネルギーの噛み合い方
    var matchScore = 72;
    var matchType = 'バランス共鳴型';
    var companyGapFilled = '';
    var frictionPoints = '';
    var matchSummary = '';

    if (comp) {
      var pair = analyzePairCompatibility(comp, candidateMeishiki);
      matchScore = pair.score;

      var compWeak = comp.fiveElements.weakest;
      var compWeak2 = comp.fiveElements.secondWeakest;
      var candPct = candidateMeishiki.fiveElements.percentages;
      var compPct = comp.fiveElements.percentages;
      var fillsGap = candPct[compWeak] >= 20 || candPct[compWeak2] >= 22;

      if (fillsGap && candPct[compWeak] >= candPct[compWeak2]) {
        companyGapFilled = '会社が不足しやすい「' + compWeak + '（' + DOMAIN_INFO[compWeak].domain + '）」を候補者が ' + candPct[compWeak] + '% 保有しており、組織の穴を埋める戦力になります。';
      } else if (fillsGap) {
        companyGapFilled = '会社の弱点寄りである「' + compWeak2 + '（' + DOMAIN_INFO[compWeak2].domain + '）」を ' + candPct[compWeak2] + '% 持っており、補完効果が期待できます。';
      } else {
        companyGapFilled = '会社の主力エネルギー（' + comp.fiveElements.strongest + '）と同調しやすく、既存方針の増強に向く資質です。';
      }

      if (fillsGap && pair.score >= 70) {
        matchType = '補完シナジー型';
        matchSummary = '会社に足りないエネルギーを無理なく補いながら、組織の生産性を底上げできる理想的な噛み合い方です。';
      } else if (isElementControlling(comp.dayMaster.element, candidateMeishiki.dayMaster.element) || isElementControlling(candidateMeishiki.dayMaster.element, comp.dayMaster.element) || Math.abs(comp.day.branchIndex - candidateMeishiki.day.branchIndex) === 6) {
        matchType = '刺激・変革型';
        matchSummary = '会社とは異なる視点・リズムを持っており、停滞を破る力がある一方、初期のすり合わせを誤ると離職リスクが高まります。';
      } else if (comp.dayMaster.element === candidateMeishiki.dayMaster.element) {
        matchType = '同質増幅型';
        matchSummary = '会社のカラーと価値観が近く早く馴染みますが、会社と同じ弱点（' + compWeak + '不足）を抱えやすいため役割の棲み分けが鍵です。';
      } else {
        matchType = '安定共鳴型';
        matchSummary = '会社の方向性に自然に沿いながら、持ち味である「' + candApt.primaryRole + '」で安定した成果を出しやすい組み合わせです。';
      }

      frictionPoints = (pair.relations.length ? pair.relations.join(' / ') + '。' : '') + pair.frictionRisk;
    } else {
      companyGapFilled = '会社設立年月日が未設定のため、候補者単体の命式バランス（最強：' + candidateMeishiki.fiveElements.strongest + ' / 最弱：' + candidateMeishiki.fiveElements.weakest + '）から診断しています。';
      matchSummary = '候補者は「' + candApt.primaryRole + '」の資質が高く、指示系統と役割を明確にすることで即戦力化しやすいタイプです。';
      frictionPoints = candApt.watchOuts[0];
    }

    // 2. 面接で聞くべき3つの質問（必ず3件：適性・摩擦耐久・課題補完）
    var centerTg = candApt.centerTenGod;
    var q1 = buildRoleInterviewQuestion(candApt.primaryRoleKey, candApt.primaryRole);
    var q2 = buildFrictionInterviewQuestion(centerTg, candidateMeishiki.dayMaster);
    var q3 = buildGapOrStyleQuestion(comp, candidateMeishiki, candApt);

    // 3. 入社後に活かすための接し方＆メンター候補
    var mentorList = [];
    (Array.isArray(existingMembers) ? existingMembers : []).forEach(function (em) {
      if (!em || !em.meishiki) return;
      var p = analyzePairCompatibility(em.meishiki, candidateMeishiki);
      mentorList.push({
        id: em.id || '',
        name: em.name || '',
        department: em.department || '',
        score: p.score,
        grade: p.grade,
        reason: p.relations[0] || p.label
      });
    });
    mentorList.sort(function (a, b) { return b.score - a.score; });

    return {
      energyMatch: {
        score: matchScore,
        matchType: matchType,
        summary: matchSummary,
        companyGapFilled: companyGapFilled,
        frictionPoints: frictionPoints,
        bestRole: candApt.primaryRole,
        bestRoleKey: candApt.primaryRoleKey,
        aptitude: candApt
      },
      interviewQuestions: [q1, q2, q3],
      onboardingGuide: {
        first90Days: buildFirst90DaysGuide(candApt.primaryRoleKey, centerTg),
        effectiveInstruction: candApt.instructionStyle,
        ngApproach: candApt.ngApproach,
        motivationSwitch: candApt.motivationSwitch,
        recommendedMentors: mentorList.slice(0, 3)
      }
    };
  }

  function buildRoleInterviewQuestion(roleKey, roleLabel) {
    if (roleKey === 'attack') {
      return {
        title: '① 推進力・自走力の見極め（' + roleLabel + '）',
        question: '「前例や細かいマニュアルがまだ整っていない仕事を任されたとき、最初に何を確認してどう進めますか？」',
        intent: 'スピード推進型の資質が「独断暴走」ではなく「ゴール逆算の自走」として機能するかを見る。',
        goodSign: 'ゴール・納期・最低限のNGラインを先に確認し、小さく試しながら進める具体例が出る。',
        cautionSign: '「全部指示がないと動けない」または「確認せず勝手にやり切る」と極端に偏る。'
      };
    }
    if (roleKey === 'defense') {
      return {
        title: '① 品質維持・正確性の見極め（' + roleLabel + '）',
        question: '「忙しい現場で『スピード優先で少し雑になりそう』な場面に直面したら、どうやってミスやロスを防ぎますか？」',
        intent: '守り・管理資質が繁忙時にも崩れないか、あるいは完璧主義で止まりすぎないかを確認する。',
        goodSign: '削ってよい工程と絶対外せない確認ポイントを切り分けた実体験が語れる。',
        cautionSign: '状況に関係なく抱え込んでパンクする、または気合論だけで具体策がない。'
      };
    }
    return {
      title: '① 仕組み化・改善姿勢の見極め（' + roleLabel + '）',
      question: '「これまでの職場で『このやり方はムダが多いな』と感じたとき、実際にどう変えましたか？変えられなかった場合はどう対処しましたか？」',
      intent: '仕組み化資質が「不満・批判」で終わるか、「現場が回る提案」に変換できるかを見抜く。',
      goodSign: '周囲の納得を得ながら手順やツールを小さく改善したエピソードがある。',
      cautionSign: '「上が分かってくれなかった」と他責だけで終わり、自分なりの工夫が見えない。'
    };
  }

  function buildFrictionInterviewQuestion(centerTg, dayMaster) {
    var prof = TEN_GOD_PROFILES[centerTg] || TEN_GOD_PROFILES['比肩'];
    var group = prof.group;
    if (group === '自立') {
      return {
        title: '② チーム協調・摩擦耐久の確認（中心星：' + centerTg + '）',
        question: '「自分のやり方と違う手順を会社から求められたとき、どうやって折り合いをつけていますか？」',
        intent: '独立心・自己完結力の強いタイプが、組織ルールと衝突して早期離職しないかを測る。',
        goodSign: '「まず目的・理由を確認し、納得した上で試してみる」と柔軟なプロセスを持っている。',
        cautionSign: '「自分のやり方が正しいので譲れない」と硬直的、または黙って不満を溜める傾向。'
      };
    }
    if (group === '表現') {
      return {
        title: '② 指摘の受け止め・定着確認（中心星：' + centerTg + '）',
        question: '「仕事で厳しい指摘や改善フィードバックを受けたとき、どんな伝え方をされると一番動きやすいですか？」',
        intent: '繊細さや表現意欲を持つ資質が、現場の指導トーンで萎縮・離職しないかを確認する。',
        goodSign: '感情ではなく事実ベース・期待値の共有を望むなど、自分の取扱説明書を言語化できる。',
        cautionSign: '指摘を受けた経験自体を極端に避ける、または相手への不満ばかりが先に出る。'
      };
    }
    if (group === '官') {
      return {
        title: '② 変化・イレギュラー対応の確認（中心星：' + centerTg + '）',
        question: '「当日の天候や急な予定変更で朝決めた段取りが変わったとき、どうやって気持ちと作業を切り替えますか？」',
        intent: '責任感・規律性（' + dayMaster.char + '／' + centerTg + '）が強いほど予定変更にストレスを感じやすいため、柔軟性を確認する。',
        goodSign: '優先順位の付け替え基準や、周囲へ即相談する習慣を持っている。',
        cautionSign: '予定変更への強い拒否感や、混乱して手が止まるエピソードが目立つ。'
      };
    }
    if (group === '財') {
      return {
        title: '② 継続力・ルーチン耐性の確認（中心星：' + centerTg + '）',
        question: '「毎日同じリズムで繰り返す地味な作業と、変化の多い作業ではどちらが集中できますか？苦手な方はどう乗り切っていますか？」',
        intent: '財星タイプの飽きやすさ／慎重さのバランスと、現場作業とのミスマッチを防ぐ。',
        goodSign: '自分の得意不得意を自覚し、記録やタイム区切りなど工夫で乗り切っている。',
        cautionSign: '「何でもできます」と曖昧に答え、過去の短期離職理由と整合しない。'
      };
    }
    return {
      title: '② 実践スピード・現場適合の確認（中心星：' + centerTg + '）',
      question: '「頭で納得してから動くタイプですか、まず手を動かしながら覚えるタイプですか？急ぎの現場ではどう対応しますか？」',
      intent: '思考・分析寄りの資質（' + centerTg + '）が、現場のスピード感の中で萎縮せず動けるかを見る。',
      goodSign: '「全体像を5分で確認してから動き、やりながら詰める」などバランスが取れている。',
      cautionSign: '完璧に理解するまで一切動けず、現場のテンポと噛み合わない。'
    };
  }

  function buildGapOrStyleQuestion(companyMeishiki, candidateMeishiki, candApt) {
    var compStrong = companyMeishiki ? companyMeishiki.fiveElements.strongest : candidateMeishiki.fiveElements.strongest;
    var candWeak = candidateMeishiki.fiveElements.weakest;
    return {
      title: '③ 会社の弱点補完・苦手な領域の線引き確認（弱五行：' + candWeak + '）',
      question: '「逆に、これまでの仕事で『正直これは苦手・消耗した』と感じた業務は何ですか？当社は' + DOMAIN_INFO[compStrong].domain + 'を重視する社風ですが、どう関われそうですか？」',
      intent: '入社後に「苦手な領域を気合でやらせて消耗させる」失敗を防ぎ、最初から配置と外注/仕組み補完を決めるため。',
      goodSign: '苦手業務を隠さず共有でき、「チェックシートやペア作業なら対応できる」と現実的な線引きができる。',
      cautionSign: '弱点を隠そうとして無理を引き受け、入社3ヶ月以内にバーンアウトするパターン。'
    };
  }

  function buildFirst90DaysGuide(roleKey, centerTg) {
    if (roleKey === 'attack') {
      return '最初の1ヶ月は基本ルールと安全基準だけを共有し、2ヶ月目以降は小さな完結ミッション（1日の段取りや小改善）を任せて成功体験を作ると一気に伸びます。';
    }
    if (roleKey === 'defense') {
      return '最初の2週間で「正しい手順・合格基準・確認相手」を明文化して渡すことが最重要です。曖昧さを減らすほど、ミスゼロの堅実な戦力になります。';
    }
    return '最初の1ヶ月は現場の実作業を一通り経験させつつ、「気づいたムダをメモして共有してほしい」と改善視点の役割を与えると、定着と仕組み化の両方が進みます。';
  }

  var api = {
    ELEMENTS: ELEMENTS,
    ELEMENT_COLORS: ELEMENT_COLORS,
    STEMS: STEMS,
    BRANCHES: BRANCHES,
    TEN_GOD_PROFILES: TEN_GOD_PROFILES,
    DOMAIN_INFO: DOMAIN_INFO,
    parseYmd: parseYmd,
    getSolarTermDay: getSolarTermDay,
    calcPillars: calcPillars,
    analyzeWorkAptitude: analyzeWorkAptitude,
    analyzePairCompatibility: analyzePairCompatibility,
    analyzeOrgBalance: analyzeOrgBalance,
    analyzeCycleTimeline: analyzeCycleTimeline,
    diagnoseCandidate: diagnoseCandidate
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.PassionMapMeishiki = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
