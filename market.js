/**
 * 市況情報モジュール
 * 全国47都道府県の青果市場市況（独自日報＋農水省14都市＋近隣参照）、
 * 農園共通の表示設定、去年の市場データ閲覧・前年比較に対応。
 */
(function () {
  'use strict';

  const MARKET_CATALOG = [
    // 北海道・東北
    { key: 'hokkaido', prefCode: '01', prefName: '北海道', block: '北海道・東北', tabLabel: '北海道・札幌', title: '札幌市中央卸売市場（青果）', defaultMarket: '札幌', sourceType: 'maff14', dataRegion: 'hokkaido', color: '#0277BD', border: '#81D4FA', bg: '#E1F5FE', officialUrl: 'https://www.sapporo-market.gr.jp/' },
    { key: 'aomori', prefCode: '02', prefName: '青森', block: '北海道・東北', tabLabel: '青森(仙台参照)', title: '青森県（参照：仙台市中央卸売市場）', defaultMarket: '仙台', sourceType: 'proxy', dataRegion: 'miyagi', proxyNote: '青森県内の日別公開CSVが未提供のため、東北拠点の仙台市場データを参照表示しています。', color: '#00838F', border: '#80DEEA', bg: '#E0F7FA', officialUrl: 'https://www.city.aomori.aomori.jp/shijo/' },
    { key: 'iwate', prefCode: '03', prefName: '岩手', block: '北海道・東北', tabLabel: '岩手(仙台参照)', title: '岩手県（参照：仙台市中央卸売市場）', defaultMarket: '仙台', sourceType: 'proxy', dataRegion: 'miyagi', proxyNote: '岩手県内の日別公開CSVが未提供のため、東北拠点の仙台市場データを参照表示しています。', color: '#00838F', border: '#80DEEA', bg: '#E0F7FA', officialUrl: 'https://www.city.morioka.iwate.jp/jigyousha/shijo/' },
    { key: 'miyagi', prefCode: '04', prefName: '宮城', block: '北海道・東北', tabLabel: '宮城・仙台', title: '仙台市中央卸売市場（青果）', defaultMarket: '仙台', sourceType: 'maff14', dataRegion: 'miyagi', color: '#00838F', border: '#80DEEA', bg: '#E0F7FA', officialUrl: 'https://www.city.sendai.jp/shijogyomu/kurashi/shizen/nogyo/chuooshuorishijo/torihiki.html' },
    { key: 'akita', prefCode: '05', prefName: '秋田', block: '北海道・東北', tabLabel: '秋田(仙台参照)', title: '秋田県（参照：仙台市中央卸売市場）', defaultMarket: '仙台', sourceType: 'proxy', dataRegion: 'miyagi', proxyNote: '秋田県内の日別公開CSVが未提供のため、東北拠点の仙台市場データを参照表示しています。', color: '#00838F', border: '#80DEEA', bg: '#E0F7FA', officialUrl: 'https://www.city.akita.lg.jp/jigyosha/shijo/' },
    { key: 'yamagata', prefCode: '06', prefName: '山形', block: '北海道・東北', tabLabel: '山形(仙台参照)', title: '山形県（参照：仙台市中央卸売市場）', defaultMarket: '仙台', sourceType: 'proxy', dataRegion: 'miyagi', proxyNote: '山形県内の日別公開CSVが未提供のため、東北拠点の仙台市場データを参照表示しています。', color: '#00838F', border: '#80DEEA', bg: '#E0F7FA', officialUrl: 'https://www.yamagata-maruka.co.jp/' },
    { key: 'fukushima', prefCode: '07', prefName: '福島', block: '北海道・東北', tabLabel: '福島(仙台参照)', title: '福島県（参照：仙台市中央卸売市場）', defaultMarket: '仙台', sourceType: 'proxy', dataRegion: 'miyagi', proxyNote: '福島県内の日別公開CSVが未提供のため、東北拠点の仙台市場データを参照表示しています。', color: '#00838F', border: '#80DEEA', bg: '#E0F7FA', officialUrl: 'https://www.city.fukushima.fukushima.jp/shijo-gyomu/' },
    // 関東
    { key: 'ibaraki', prefCode: '08', prefName: '茨城', block: '関東', tabLabel: '茨城(大田参照)', title: '茨城県（参照：東京都中央卸売市場 大田）', defaultMarket: '大田', sourceType: 'proxy', dataRegion: 'tokyo', proxyNote: '茨城県内の日別公開CSVが未提供のため、主要取引先の東京・大田市場データを参照表示しています。', color: '#E65100', border: '#FFCC80', bg: '#FFF8E1', officialUrl: 'https://www.pref.ibaraki.jp/nourin/ryutsu/shijo/' },
    { key: 'tochigi', prefCode: '09', prefName: '栃木', block: '関東', tabLabel: '栃木(大田参照)', title: '栃木県（参照：東京都中央卸売市場 大田）', defaultMarket: '大田', sourceType: 'proxy', dataRegion: 'tokyo', proxyNote: '栃木県内の日別公開CSVが未提供のため、主要取引先の東京・大田市場データを参照表示しています。', color: '#E65100', border: '#FFCC80', bg: '#FFF8E1', officialUrl: 'https://www.city.utsunomiya.lg.jp/shisetsu/sangyo/shijo/' },
    { key: 'gunma', prefCode: '10', prefName: '群馬', block: '関東', tabLabel: '群馬(大田参照)', title: '群馬県（参照：東京都中央卸売市場 大田）', defaultMarket: '大田', sourceType: 'proxy', dataRegion: 'tokyo', proxyNote: '群馬県内の日別公開CSVが未提供のため、主要取引先の東京・大田市場データを参照表示しています。', color: '#E65100', border: '#FFCC80', bg: '#FFF8E1', officialUrl: 'https://www.pref.gunma.jp/page/5794.html' },
    { key: 'saitama', prefCode: '11', prefName: '埼玉', block: '関東', tabLabel: '埼玉(大田参照)', title: '埼玉県（参照：東京都中央卸売市場 大田）', defaultMarket: '大田', sourceType: 'proxy', dataRegion: 'tokyo', proxyNote: '埼玉県内の日別公開CSVが未提供のため、首都圏拠点の東京・大田市場データを参照表示しています。', color: '#E65100', border: '#FFCC80', bg: '#FFF8E1', officialUrl: 'https://www.pref.saitama.lg.jp/a0902/oroshiuri/' },
    { key: 'chiba', prefCode: '12', prefName: '千葉', block: '関東', tabLabel: '千葉(大田参照)', title: '千葉県（参照：東京都中央卸売市場 大田）', defaultMarket: '大田', sourceType: 'proxy', dataRegion: 'tokyo', proxyNote: '千葉県内の日別公開CSVが未提供のため、首都圏拠点の東京・大田市場データを参照表示しています。', color: '#E65100', border: '#FFCC80', bg: '#FFF8E1', officialUrl: 'https://www.city.chiba.jp/keizainosei/keizai/shijo/' },
    { key: 'tokyo', prefCode: '13', prefName: '東京（大田）', block: '関東', tabLabel: '東京・大田', title: '東京都中央卸売市場（大田）野菜', defaultMarket: '大田', sourceType: 'direct', dataRegion: 'tokyo', color: '#E65100', border: '#FFCC80', bg: '#FFF8E1', sourceNote: '単価は取引単位あたり（例: 10kg）。出典: 東京都中央卸売市場日報（青果・大田）', officialUrl: 'https://www.shijou-nippo.metro.tokyo.lg.jp/' },
    { key: 'tokyo_toyosu', prefCode: '13', prefName: '東京（豊洲）', block: '関東', tabLabel: '東京・豊洲', title: '東京都中央卸売市場（豊洲）野菜', defaultMarket: '豊洲', sourceType: 'direct', dataRegion: 'tokyo_toyosu', color: '#EF6C00', border: '#FFE0B2', bg: '#FFF3E0', sourceNote: '単価は取引単位あたり（例: 10kg）。出典: 東京都中央卸売市場日報（青果・豊洲）', officialUrl: 'https://www.shijou-nippo.metro.tokyo.lg.jp/' },
    { key: 'kanagawa', prefCode: '14', prefName: '神奈川', block: '関東', tabLabel: '神奈川・横浜', title: '横浜市中央卸売市場（青果）', defaultMarket: '横浜', sourceType: 'maff14', dataRegion: 'kanagawa', color: '#1976D2', border: '#90CAF9', bg: '#E3F2FD', officialUrl: 'https://www.city.yokohama.lg.jp/business/bunyabetsu/kankyo-nogyo-suisan/ichiba/' },
    // 中部・北陸
    { key: 'niigata', prefCode: '15', prefName: '新潟', block: '中部・北陸', tabLabel: '新潟(金沢参照)', title: '新潟県（参照：金沢市中央卸売市場）', defaultMarket: '金沢', sourceType: 'proxy', dataRegion: 'ishikawa', proxyNote: '新潟県内の日別公開CSVが未提供のため、北陸拠点の金沢市場データを参照表示しています。', color: '#00796B', border: '#80CBC4', bg: '#E0F2F1', officialUrl: 'https://www.city.niigata.lg.jp/business/shoko/ichiba/' },
    { key: 'toyama', prefCode: '16', prefName: '富山', block: '中部・北陸', tabLabel: '富山(金沢参照)', title: '富山県（参照：金沢市中央卸売市場）', defaultMarket: '金沢', sourceType: 'proxy', dataRegion: 'ishikawa', proxyNote: '富山県内の日別公開CSVが未提供のため、北陸拠点の金沢市場データを参照表示しています。', color: '#00796B', border: '#80CBC4', bg: '#E0F2F1', officialUrl: 'https://www.city.toyama.lg.jp/jigyosha/sangyo/shijo/' },
    { key: 'ishikawa', prefCode: '17', prefName: '石川', block: '中部・北陸', tabLabel: '石川・金沢', title: '金沢市中央卸売市場（青果）', defaultMarket: '金沢', sourceType: 'maff14', dataRegion: 'ishikawa', color: '#00796B', border: '#80CBC4', bg: '#E0F2F1', officialUrl: 'https://www4.city.kanazawa.lg.jp/soshikikarasagasu/chuoichiba/' },
    { key: 'fukui', prefCode: '18', prefName: '福井', block: '中部・北陸', tabLabel: '福井(京都参照)', title: '福井県（参照：京都市中央卸売市場）', defaultMarket: '京都', sourceType: 'proxy', dataRegion: 'kyoto', proxyNote: '福井県内の日別公開CSVが未提供のため、近隣の京都市中央卸売市場データを参照表示しています。', color: '#5E35B1', border: '#B39DDB', bg: '#EDE7F6', officialUrl: 'https://www.city.fukui.lg.jp/sigoto/nourin/ichiba/' },
    { key: 'yamanashi', prefCode: '19', prefName: '山梨', block: '中部・北陸', tabLabel: '山梨(大田参照)', title: '山梨県（参照：東京都中央卸売市場 大田）', defaultMarket: '大田', sourceType: 'proxy', dataRegion: 'tokyo', proxyNote: '山梨県内の日別公開CSVが未提供のため、主要取引先の東京・大田市場データを参照表示しています。', color: '#E65100', border: '#FFCC80', bg: '#FFF8E1', officialUrl: 'https://www.city.kofu.yamanashi.jp/chuoichiba/' },
    { key: 'nagano', prefCode: '20', prefName: '長野', block: '中部・北陸', tabLabel: '長野(名古屋参照)', title: '長野県（参照：名古屋市中央卸売市場）', defaultMarket: '名古屋', sourceType: 'proxy', dataRegion: 'aichi', proxyNote: '長野県内の日別公開CSVが未提供のため、中部拠点の名古屋市場データを参照表示しています。', color: '#C62828', border: '#EF9A9A', bg: '#FFEBEE', officialUrl: 'https://www.city.nagano.nagano.jp/n802000/contents/p001889.html' },
    { key: 'gifu', prefCode: '21', prefName: '岐阜', block: '中部・北陸', tabLabel: '岐阜(名古屋参照)', title: '岐阜県（参照：名古屋市中央卸売市場）', defaultMarket: '名古屋', sourceType: 'proxy', dataRegion: 'aichi', proxyNote: '岐阜県内の日別公開CSVが未提供のため、中部拠点の名古屋市場データを参照表示しています。', color: '#C62828', border: '#EF9A9A', bg: '#FFEBEE', officialUrl: 'https://www.city.gifu.lg.jp/business/sangyo/1005593/' },
    { key: 'shizuoka', prefCode: '22', prefName: '静岡', block: '中部・北陸', tabLabel: '静岡(横浜参照)', title: '静岡県（参照：横浜市中央卸売市場）', defaultMarket: '横浜', sourceType: 'proxy', dataRegion: 'kanagawa', proxyNote: '静岡県内の日別公開CSVが未提供のため、近隣の横浜市場データを参照表示しています。', color: '#1976D2', border: '#90CAF9', bg: '#E3F2FD', officialUrl: 'https://www.city.shizuoka.lg.jp/s2049/s001383.html' },
    { key: 'aichi', prefCode: '23', prefName: '愛知', block: '中部・北陸', tabLabel: '愛知・名古屋', title: '名古屋市中央卸売市場（青果）', defaultMarket: '名古屋', sourceType: 'maff14', dataRegion: 'aichi', color: '#C62828', border: '#EF9A9A', bg: '#FFEBEE', officialUrl: 'https://www.city.nagoya.jp/jigyosha/category/37-13-0-0-0-0-0-0-0-0.html' },
    // 近畿
    { key: 'mie', prefCode: '24', prefName: '三重', block: '近畿', tabLabel: '三重(名古屋参照)', title: '三重県（参照：名古屋市中央卸売市場）', defaultMarket: '名古屋', sourceType: 'proxy', dataRegion: 'aichi', proxyNote: '三重県内の日別公開CSVが未提供のため、近隣の名古屋市場データを参照表示しています。', color: '#C62828', border: '#EF9A9A', bg: '#FFEBEE', officialUrl: 'https://www.pref.mie.lg.jp/RYUTSU/' },
    { key: 'shiga', prefCode: '25', prefName: '滋賀', block: '近畿', tabLabel: '滋賀(京都参照)', title: '滋賀県（参照：京都市中央卸売市場）', defaultMarket: '京都', sourceType: 'proxy', dataRegion: 'kyoto', proxyNote: '滋賀県内の日別公開CSVが未提供のため、近隣の京都市場データを参照表示しています。', color: '#5E35B1', border: '#B39DDB', bg: '#EDE7F6', officialUrl: 'https://www.pref.shiga.lg.jp/ippan/shigotosangyou/nougyou/ryuutsuu/' },
    { key: 'kyoto', prefCode: '26', prefName: '京都', block: '近畿', tabLabel: '京都', title: '京都市中央卸売市場（青果）', defaultMarket: '京都', sourceType: 'maff14', dataRegion: 'kyoto', color: '#5E35B1', border: '#B39DDB', bg: '#EDE7F6', officialUrl: 'https://www.city.kyoto.lg.jp/sankan/soshiki/8-2-0-0-0_6.html' },
    { key: 'osaka', prefCode: '27', prefName: '大阪（本場）', block: '近畿', tabLabel: '大阪・本場', title: '大阪市中央卸売市場（本場）野菜', defaultMarket: '本場', sourceType: 'direct', dataRegion: 'osaka', color: '#1565C0', border: '#BBDEFB', bg: '#F5F9FC', sourceNote: '単価は取引単位あたり（例: 10kg）または農水省1kgあたり。出典: 大阪市中央卸売市場 / 農水省青果物卸売市場調査', officialUrl: 'https://www.city.osaka.lg.jp/shisei/category/1685-7-3-0-0.html' },
    { key: 'osaka_tobu', prefCode: '27', prefName: '大阪（東部）', block: '近畿', tabLabel: '大阪・東部', title: '大阪市中央卸売市場（東部）野菜', defaultMarket: '東部', sourceType: 'direct', dataRegion: 'osaka_tobu', color: '#0277BD', border: '#B3E5FC', bg: '#E1F5FE', sourceNote: '出典: 大阪市中央卸売市場（東部）/ 農水省青果物卸売市場調査', officialUrl: 'https://www.city.osaka.lg.jp/shisei/category/1685-7-3-0-0.html' },
    { key: 'hyogo', prefCode: '28', prefName: '兵庫', block: '近畿', tabLabel: '兵庫・神戸', title: '神戸市中央卸売市場（青果）', defaultMarket: '神戸', sourceType: 'maff14', dataRegion: 'hyogo', color: '#283593', border: '#9FA8DA', bg: '#E8EAF6', officialUrl: 'https://www.city.kobe.lg.jp/a28246/business/sangyoshinko/shijo/' },
    { key: 'nara', prefCode: '29', prefName: '奈良', block: '近畿', tabLabel: '奈良(大阪参照)', title: '奈良県（参照：大阪市中央卸売市場 本場）', defaultMarket: '本場', sourceType: 'proxy', dataRegion: 'osaka', proxyNote: '奈良県内の日別公開CSVが未提供のため、近隣の大阪・本場市場データを参照表示しています。', color: '#1565C0', border: '#BBDEFB', bg: '#F5F9FC', officialUrl: 'https://www.pref.nara.jp/1661.htm' },
    { key: 'wakayama', prefCode: '30', prefName: '和歌山', block: '近畿', tabLabel: '和歌山(大阪参照)', title: '和歌山県（参照：大阪市中央卸売市場 本場）', defaultMarket: '本場', sourceType: 'proxy', dataRegion: 'osaka', proxyNote: '和歌山県内の日別公開CSVが未提供のため、近隣の大阪・本場市場データを参照表示しています。', color: '#1565C0', border: '#BBDEFB', bg: '#F5F9FC', officialUrl: 'https://www.city.wakayama.wakayama.jp/jigyosha/ichiba/' },
    // 中国・四国
    { key: 'tottori', prefCode: '31', prefName: '鳥取', block: '中国・四国', tabLabel: '鳥取(神戸参照)', title: '鳥取県（参照：神戸市中央卸売市場）', defaultMarket: '神戸', sourceType: 'proxy', dataRegion: 'hyogo', proxyNote: '鳥取県内の日別公開CSVが未提供のため、近隣の神戸市場データを参照表示しています。', color: '#283593', border: '#9FA8DA', bg: '#E8EAF6', officialUrl: 'https://www.pref.tottori.lg.jp/shijou/' },
    { key: 'shimane', prefCode: '32', prefName: '島根', block: '中国・四国', tabLabel: '島根(広島参照)', title: '島根県（参照：広島市中央卸売市場）', defaultMarket: '広島', sourceType: 'proxy', dataRegion: 'hiroshima', proxyNote: '島根県内の日別公開CSVが未提供のため、中国地方拠点の広島市場データを参照表示しています。', color: '#AD1457', border: '#F48FB1', bg: '#FCE4EC', officialUrl: 'https://www.pref.shimane.lg.jp/industry/norin/nogyo/ryutsu/' },
    { key: 'okayama', prefCode: '33', prefName: '岡山', block: '中国・四国', tabLabel: '岡山(神戸参照)', title: '岡山県（参照：神戸市中央卸売市場）', defaultMarket: '神戸', sourceType: 'proxy', dataRegion: 'hyogo', proxyNote: '岡山県内の日別公開CSVが未提供のため、近隣の神戸市場データを参照表示しています。', color: '#283593', border: '#9FA8DA', bg: '#E8EAF6', officialUrl: 'https://www.city.okayama.jp/jigyosha/category/5-5-0-0-0-0-0-0-0-0.html' },
    { key: 'hiroshima', prefCode: '34', prefName: '広島', block: '中国・四国', tabLabel: '広島', title: '広島市中央卸売市場（青果）', defaultMarket: '広島', sourceType: 'maff14', dataRegion: 'hiroshima', color: '#AD1457', border: '#F48FB1', bg: '#FCE4EC', officialUrl: 'https://www.city.hiroshima.lg.jp/site/chuo-ichiba/' },
    { key: 'yamaguchi', prefCode: '35', prefName: '山口', block: '中国・四国', tabLabel: '山口(北九州参照)', title: '山口県（参照：北九州市中央卸売市場）', defaultMarket: '北九州', sourceType: 'proxy', dataRegion: 'fukuoka_kitakyushu', proxyNote: '山口県内の日別公開CSVが未提供のため、近隣の北九州市場データを参照表示しています。', color: '#BF360C', border: '#FFAB91', bg: '#FBE9E7', officialUrl: 'https://www.pref.yamaguchi.lg.jp/soshiki/99/' },
    { key: 'tokushima', prefCode: '36', prefName: '徳島', block: '中国・四国', tabLabel: '徳島(高松参照)', title: '徳島県（参照：高松市中央卸売市場）', defaultMarket: '高松', sourceType: 'proxy', dataRegion: 'kagawa', proxyNote: '徳島県内の日別公開CSVが未提供のため、四国拠点の高松市場データを参照表示しています。', color: '#2E7D32', border: '#A5D6A7', bg: '#E8F5E9', officialUrl: 'https://www.city.tokushima.tokushima.jp/shisetsu/sangyo_shisetsu/shijo/' },
    { key: 'kagawa', prefCode: '37', prefName: '香川', block: '中国・四国', tabLabel: '香川・高松', title: '高松市中央卸売市場（青果）', defaultMarket: '高松', sourceType: 'maff14', dataRegion: 'kagawa', color: '#2E7D32', border: '#A5D6A7', bg: '#E8F5E9', officialUrl: 'https://www.city.takamatsu.kagawa.jp/kurashi/kurashi/shijo/' },
    { key: 'ehime', prefCode: '38', prefName: '愛媛', block: '中国・四国', tabLabel: '愛媛(高松参照)', title: '愛媛県（参照：高松市中央卸売市場）', defaultMarket: '高松', sourceType: 'proxy', dataRegion: 'kagawa', proxyNote: '愛媛県内の日別公開CSVが未提供のため、四国拠点の高松市場データを参照表示しています。', color: '#2E7D32', border: '#A5D6A7', bg: '#E8F5E9', officialUrl: 'https://www.city.matsuyama.ehime.jp/shisei/keizai/chuoichiba/' },
    { key: 'kochi', prefCode: '39', prefName: '高知', block: '中国・四国', tabLabel: '高知(高松参照)', title: '高知県（参照：高松市中央卸売市場）', defaultMarket: '高松', sourceType: 'proxy', dataRegion: 'kagawa', proxyNote: '高知県内の日別公開CSVが未提供のため、四国拠点の高松市場データを参照表示しています。', color: '#2E7D32', border: '#A5D6A7', bg: '#E8F5E9', officialUrl: 'https://www.city.kochi.kochi.jp/soshiki/37/' },
    // 九州・沖縄
    { key: 'fukuoka', prefCode: '40', prefName: '福岡（福岡）', block: '九州・沖縄', tabLabel: '福岡', title: '福岡市中央卸売市場（青果）', defaultMarket: '福岡', sourceType: 'maff14', dataRegion: 'fukuoka', color: '#D84315', border: '#FFAB91', bg: '#FBE9E7', officialUrl: 'https://www.city.fukuoka.lg.jp/nosui/seikashijyo/' },
    { key: 'fukuoka_kitakyushu', prefCode: '40', prefName: '福岡（北九州）', block: '九州・沖縄', tabLabel: '北九州', title: '北九州市中央卸売市場（青果）', defaultMarket: '北九州', sourceType: 'maff14', dataRegion: 'fukuoka_kitakyushu', color: '#BF360C', border: '#FFAB91', bg: '#FBE9E7', officialUrl: 'https://www.city.kitakyushu.lg.jp/san-kei/file_0010.html' },
    { key: 'saga', prefCode: '41', prefName: '佐賀', block: '九州・沖縄', tabLabel: '佐賀(福岡参照)', title: '佐賀県（参照：福岡市中央卸売市場）', defaultMarket: '福岡', sourceType: 'proxy', dataRegion: 'fukuoka', proxyNote: '佐賀県内の日別公開CSVが未提供のため、九州拠点の福岡市場データを参照表示しています。', color: '#D84315', border: '#FFAB91', bg: '#FBE9E7', officialUrl: 'https://www.pref.saga.lg.jp/kiji00315214/' },
    { key: 'nagasaki', prefCode: '42', prefName: '長崎', block: '九州・沖縄', tabLabel: '長崎(福岡参照)', title: '長崎県（参照：福岡市中央卸売市場）', defaultMarket: '福岡', sourceType: 'proxy', dataRegion: 'fukuoka', proxyNote: '長崎県内の日別公開CSVが未提供のため、九州拠点の福岡市場データを参照表示しています。', color: '#D84315', border: '#FFAB91', bg: '#FBE9E7', officialUrl: 'https://www.city.nagasaki.lg.jp/jigyo/360000/366000/' },
    { key: 'kumamoto', prefCode: '43', prefName: '熊本', block: '九州・沖縄', tabLabel: '熊本(福岡参照)', title: '熊本県（参照：福岡市中央卸売市場）', defaultMarket: '福岡', sourceType: 'proxy', dataRegion: 'fukuoka', proxyNote: '熊本県内の日別公開CSVが未提供のため、九州拠点の福岡市場データを参照表示しています。', color: '#D84315', border: '#FFAB91', bg: '#FBE9E7', officialUrl: 'https://www.kumamoto-seika.co.jp/' },
    { key: 'oita', prefCode: '44', prefName: '大分', block: '九州・沖縄', tabLabel: '大分(北九州参照)', title: '大分県（参照：北九州市中央卸売市場）', defaultMarket: '北九州', sourceType: 'proxy', dataRegion: 'fukuoka_kitakyushu', proxyNote: '大分県内の日別公開CSVが未提供のため、近隣の北九州市場データを参照表示しています。', color: '#BF360C', border: '#FFAB91', bg: '#FBE9E7', officialUrl: 'https://www.city.oita.oita.jp/o158/shigotosangyo/noringyo/ichiba/' },
    { key: 'miyazaki', prefCode: '45', prefName: '宮崎', block: '九州・沖縄', tabLabel: '宮崎(福岡参照)', title: '宮崎県（参照：福岡市中央卸売市場）', defaultMarket: '福岡', sourceType: 'proxy', dataRegion: 'fukuoka', proxyNote: '宮崎県内の日別公開CSVが未提供のため、九州拠点の福岡市場データを参照表示しています。', color: '#D84315', border: '#FFAB91', bg: '#FBE9E7', officialUrl: 'https://www.city.miyazaki.miyazaki.jp/business/commerce/market/' },
    { key: 'kagoshima', prefCode: '46', prefName: '鹿児島', block: '九州・沖縄', tabLabel: '鹿児島(福岡参照)', title: '鹿児島県（参照：福岡市中央卸売市場）', defaultMarket: '福岡', sourceType: 'proxy', dataRegion: 'fukuoka', proxyNote: '鹿児島県内の日別公開CSVが未提供のため、九州拠点の福岡市場データを参照表示しています。', color: '#D84315', border: '#FFAB91', bg: '#FBE9E7', officialUrl: 'https://www.city.kagoshima.lg.jp/keizai/shijo/' },
    { key: 'okinawa', prefCode: '47', prefName: '沖縄', block: '九州・沖縄', tabLabel: '沖縄', title: '沖縄県中央卸売市場（青果）', defaultMarket: '沖縄', sourceType: 'maff14', dataRegion: 'okinawa', color: '#00897B', border: '#80CBC4', bg: '#E0F2F1', officialUrl: 'https://www.pref.okinawa.jp/shigoto/nogyo/1009911/' }
  ];

  const MARKET_BLOCKS = ['北海道・東北', '関東', '中部・北陸', '近畿', '中国・四国', '九州・沖縄'];

  const MARKETS = {
    fertilizer: {
      key: 'fertilizer',
      title: '肥料価格・国際原料動向（月次）',
      color: '#2E7D32',
      border: '#A5D6A7',
      bg: '#F1F8E9',
      getAction: 'getFertilizerMarketTrends',
      importAction: 'importFertilizerMarketTrends',
      defaultMarket: '全国・国際',
      sourceNote: '出典: 農林水産省「農業物価統計調査」(令和2年=100)・World Bank Pink Sheet・FRED/ECB為替・JA全農発表'
    },
    recommend: {
      key: 'recommend',
      title: '市場から逆算：次に売れる野菜・種まき収益予測',
      color: '#00695C',
      border: '#80CBC4',
      bg: '#E0F2F1',
      defaultMarket: '全国主要市場',
      sourceNote: '出典: 中央卸売市場日報実績 × 季節変動指数 × Open-Meteo GDD生育予測・主産地気象モデル'
    }
  };

  MARKET_CATALOG.forEach(function (item) {
    MARKETS[item.key] = Object.assign({
      sourceNote: item.sourceType === 'maff14'
        ? '単価は1kgあたり税込平均（円/kg）。出典: 農林水産省「青果物卸売市場調査（日別調査）」'
        : (item.sourceType === 'proxy'
          ? '単価は参照市場の取引単位または1kgあたり。出典: 中央卸売市場日報 / 農水省「青果物卸売市場調査」'
          : '単価は取引単位あたり（例: 10kg）。')
    }, item);
  });

  const DISPLAY_PREF_KEY = 'passionMapMarketDisplaySettings';
  const DEFAULT_DISPLAY_SETTINGS = { enabledMarkets: ['tokyo', 'osaka'], defaultMarket: 'tokyo' };

  function loadDisplaySettingsLocal_() {
    try {
      const raw = JSON.parse(localStorage.getItem(DISPLAY_PREF_KEY) || '{}');
      if (raw && Array.isArray(raw.enabledMarkets) && raw.enabledMarkets.length) {
        const list = raw.enabledMarkets.filter(function (k) { return !!MARKETS[k] && k !== 'fertilizer' && k !== 'recommend'; });
        if (list.length) {
          const def = list.indexOf(raw.defaultMarket) >= 0 ? raw.defaultMarket : list[0];
          return { enabledMarkets: list, defaultMarket: def };
        }
      }
    } catch (e) {}
    return { enabledMarkets: DEFAULT_DISPLAY_SETTINGS.enabledMarkets.slice(), defaultMarket: DEFAULT_DISPLAY_SETTINGS.defaultMarket };
  }

  function saveDisplaySettingsLocal_(settings) {
    try {
      localStorage.setItem(DISPLAY_PREF_KEY, JSON.stringify({
        enabledMarkets: settings.enabledMarkets,
        defaultMarket: settings.defaultMarket
      }));
    } catch (e) {}
  }

  let _displaySettings = loadDisplaySettingsLocal_();
  let _settingsOpen = false;
  let _settingsSaving = false;
  let _settingsSearch = '';
  let _settingsDraft = null;
  let _settingsLoadedFromServer = false;
  let _userPickedTabInOpen = false;

  let _active = _displaySettings.defaultMarket || 'tokyo';
  let _selectedDate = ''; // '' = 最新, 'YYYY-MM-DD' = 過去日
  let _compareYoY = false; // ⚖️ 昨年比較
  const _cache = {};
  const _loading = {};
  const _loadingRefresh = {};
  const _fetchedAt = {};
  const _autoRefreshed = {};
  const AUTO_CACHE_TTL_MS = 15 * 60 * 1000;
  const FERT_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
  const _forecastCtxCache = {};
  const _forecastCtxLoading = {};
  const _recState = { region: 'tokyo', sowingDate: '', cover: '露地', areaA: 10, includeOut: false };
  /** 肥料タブ状態 */
  let _fertSubTab = 'domestic'; // 'domestic' | 'intl'
  let _fertDomesticMetric = 'retail'; // 'retail' | 'index'
  let _fertIntlCurrency = 'jpy'; // 'jpy' | 'usd'
  let _fertPeriodMonths = 36; // 12 | 36 | 0(全期間)
  let _fertSelectedCode = 'all';
  let _fertSortMode = 'default'; // 'default' | 'yoy_desc' | 'yoy_asc'
  let _fertHoverIdx = -1;
  /** 選択中の品目名（空 = すべて） */
  const _selectedItems = {};
  const CHIP_PREF_KEY = 'passionMapMarketItemChips';
  /** 表示モード・グラフ状態 */
  let _viewMode = 'table'; // 'table' | 'chart'
  let _chartTab = 'compare'; // 'compare' | 'history' | 'forecast'
  let _compareMetric = 'price'; // 'price' | 'qty'
  let _perKgMode = false;
  const _historyItem = {};
  let _historyPeriodKey = '90d'; // '30d' | '90d' | '1y' | 'lastYear' | 'all'
  let _historyDays = 90;
  let _historyOverlayYoY = false;
  const _historyCache = {};
  const _yearOverviewCache = {};
  const HISTORY_CACHE_TTL_MS = 5 * 60 * 1000;
  let _historyLoadingKey = '';
  let _historyError = '';
  let _historySelectedIdx = -1;
  /** よく見る品目を先頭に出す */
  const PRIORITY_ITEMS = [
    'キャベツ', 'きゃべつ', 'だいこん', 'にんじん', 'はくさい', 'レタス', 'れたす', 'ねぎ',
    'きゅうり', 'トマト', 'とまと', 'なす', 'ピーマン', 'ぴーまん', 'ほうれん草', 'ほうれんそう',
    'こまつな', 'ブロッコリー', 'ぶろっこりー', 'かぼちゃ', 'じゃがいも', 'たまねぎ', 'ばれいしょ'
  ];

  function resolveDataRegion_(key) {
    const conf = MARKETS[key];
    return (conf && conf.dataRegion) || key || 'tokyo';
  }

  function dailyCacheKey_(dataRegion, dateStr) {
    return String(dataRegion || '') + '@' + (dateStr || 'latest');
  }

  function getDailyData_(key, dateStr) {
    if (key === 'fertilizer' || key === 'recommend') return _cache[key] || null;
    const reg = resolveDataRegion_(key);
    const dk = dailyCacheKey_(reg, dateStr != null ? dateStr : _selectedDate);
    return _cache[dk] || null;
  }

  function isDailyLoading_(key, dateStr) {
    if (key === 'fertilizer' || key === 'recommend') return !!_loading[key];
    const reg = resolveDataRegion_(key);
    const dk = dailyCacheKey_(reg, dateStr != null ? dateStr : _selectedDate);
    return !!_loading[dk];
  }

  function isDailyRefreshing_(key, dateStr) {
    if (key === 'fertilizer' || key === 'recommend') return !!_loadingRefresh[key];
    const reg = resolveDataRegion_(key);
    const dk = dailyCacheKey_(reg, dateStr != null ? dateStr : _selectedDate);
    return !!_loadingRefresh[dk];
  }

  function getSelectedSet_(key) {
    const reg = resolveDataRegion_(key);
    if (!_selectedItems[reg]) _selectedItems[reg] = new Set();
    return _selectedItems[reg];
  }

  function loadChipPrefs_() {
    try {
      const raw = JSON.parse(localStorage.getItem(CHIP_PREF_KEY) || '{}');
      Object.keys(raw || {}).forEach(function (k) {
        const list = Array.isArray(raw[k]) ? raw[k] : [];
        _selectedItems[k] = new Set(list.map(function (s) { return String(s || '').trim(); }).filter(Boolean));
      });
    } catch (e) {}
  }

  function saveChipPrefs_() {
    try {
      const out = {};
      Object.keys(_selectedItems).forEach(function (k) {
        if (_selectedItems[k] && _selectedItems[k].size) {
          out[k] = Array.from(_selectedItems[k]);
        }
      });
      localStorage.setItem(CHIP_PREF_KEY, JSON.stringify(out));
    } catch (e) {}
  }

  loadChipPrefs_();

  const ITEM_MATCH_ALIASES = {
    '大根': 'だいこん', '葉だいこん': 'はだいこん', '蕪': 'かぶ', '人参': 'にんじん',
    '牛蒡': 'ごぼう', '筍': 'たけのこ', '蓮根': 'れんこん', '白菜': 'はくさい',
    '小松菜': 'こまつな', 'ほうれん草': 'ほうれんそう', '春菊': 'しゅんぎく', '菊菜': 'しゅんぎく',
    '水菜': 'みずな', '京菜': 'きょうな', '青梗菜': 'ちんげんさい', 'キャベツ': 'きゃべつ',
    '甘藍': 'きゃべつ', '芽キャベツ': 'めきゃべつ', 'レタス': 'れたす', '結球レタス': 'れたす',
    'サニーレタス': 'さにーれたす', 'リーフレタス': 'りーふれたす', 'サラダ菜': 'さらだな',
    '長ねぎ': 'ねぎ', '白ねぎ': 'ねぎ', '青ねぎ': 'ねぎ', '葉ねぎ': 'ねぎ', '九条ねぎ': 'ねぎ',
    '胡瓜': 'きゅうり', '南瓜': 'かぼちゃ', '茄子': 'なす', 'トマト': 'とまと', 'ミニトマト': 'みにとまと',
    'ピーマン': 'ぴーまん', 'ズッキーニ': 'ずっきーに', '冬瓜': 'とうがん', 'ゴーヤー': 'にがうり',
    'いんげん': 'さやいんげん', 'えんどう': 'さやえんどう', '枝豆': 'えだまめ',
    'とうもろこし': 'すいーとこーん', 'スイートコーン': 'すいーとこーん',
    'さつまいも': 'かんしょ', '甘藷': 'かんしょ', 'じゃがいも': 'ばれいしょ', '馬鈴薯': 'ばれいしょ',
    '里芋': 'さといも', '山芋': 'やまのいも', '長いも': 'ながいも', '玉ねぎ': 'たまねぎ', '玉葱': 'たまねぎ',
    '生姜': 'しょうが', '生椎茸': 'なましいたけ', 'しいたけ': 'なましいたけ', '生しいたけ': 'なましいたけ',
    '三つ葉': 'みつば', '茗荷': 'みょうが', '蕗': 'ふき', '青しそ': 'おおば', '大葉': 'おおば'
  };

  function normalizeItemMatchKey_(rawName) {
    const s = String(rawName || '')
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/[［\[][^］\]]*[］\]]/g, '')
      .replace(/[\s　]+/g, '')
      .trim();
    if (!s) return '';
    if (ITEM_MATCH_ALIASES[s]) return ITEM_MATCH_ALIASES[s];
    const hira = s.replace(/[\u30a1-\u30f6]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0x60);
    });
    if (ITEM_MATCH_ALIASES[hira]) return ITEM_MATCH_ALIASES[hira];
    return hira.toLowerCase();
  }

  function shiftYearsYmd_(ymd, deltaYears) {
    const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    const y = Number(m[1]) + (Number(deltaYears) || 0);
    const mo = Number(m[2]);
    let d = Number(m[3]);
    if (mo === 2 && d === 29) {
      const isLeap = (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
      if (!isLeap) d = 28;
    }
    return y + '-' + pad2_(mo) + '-' + pad2_(d);
  }

  function esc_(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtNum_(n) {
    if (n == null || n === '' || isNaN(Number(n))) return '—';
    return Number(n).toLocaleString('ja-JP');
  }

  function fmtYen_(n) {
    if (n == null || n === '' || isNaN(Number(n))) return '—';
    return Number(n).toLocaleString('ja-JP') + '円';
  }

  function pad2_(n) {
    return (Number(n) < 10 ? '0' : '') + String(Number(n));
  }

  function todayYmd_() {
    const d = new Date();
    return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate());
  }

  function fmtDateLabel_(raw) {
    const s = String(raw || '').trim();
    if (!s) return '—';
    const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) return m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]);
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate());
    }
    return s;
  }

  function fmtDateTimeLabel_(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s](\d{1,2}):(\d{1,2})/);
    if (m) {
      return m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]) + ' ' + pad2_(m[4]) + ':' + pad2_(m[5]);
    }
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate())
        + ' ' + pad2_(d.getHours()) + ':' + pad2_(d.getMinutes());
    }
    return s;
  }

  function trendLabel_(t) {
    const s = String(t || '').trim();
    if (!s || s === '－' || s === '-' || s === '―') return { text: '—', color: '#78909C' };
    if (s === '▲') return { text: '大幅高', color: '#c62828' };
    if (s === '△') return { text: '高', color: '#e65100' };
    if (s === '▽') return { text: '安', color: '#1565C0' };
    if (s === '▼') return { text: '大幅安', color: '#0d47a1' };
    return { text: s, color: '#546E7A' };
  }

  function callMarketGas_(action, params) {
    if (typeof window.callGAS === 'function') {
      return window.callGAS(action, params || {});
    }
    return Promise.reject(new Error('通信モジュールが未読込です'));
  }

  function ensureLoadingStyle_() {
    if (document.getElementById('marketLoadingStyle')) return;
    const style = document.createElement('style');
    style.id = 'marketLoadingStyle';
    style.textContent = [
      '@keyframes marketSpin { to { transform: rotate(360deg); } }',
      '@keyframes marketSlide { 0% { transform: translateX(-110%); } 50% { transform: translateX(95%); } 100% { transform: translateX(285%); } }',
      '@keyframes marketPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }',
      '.fert-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.05); padding: 12px 14px; margin-bottom: 10px; }',
      '.fert-outlook-card { border-left-width: 4px; }',
      '.fert-gauge { margin: 8px 0 10px; }',
      '.fert-gauge-track { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; align-items: center; }',
      '.fert-gauge-seg { height: 8px; border-radius: 999px; opacity: 0.35; transition: all 0.15s ease; }',
      '.fert-gauge-seg.is-active { height: 11px; opacity: 1; box-shadow: 0 0 0 2px #fff, 0 0 0 3.5px currentColor; }',
      '.fert-gauge-labels { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; margin-top: 4px; font-size: 9.5px; color: #78909C; text-align: center; }',
      '.fert-gauge-labels span.is-active { font-weight: 800; color: #263238; }',
      '.fert-kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 8px; }',
      '.fert-kpi { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; font-variant-numeric: tabular-nums; }',
      '.fert-kpi-label { font-size: 10.5px; color: #64748b; font-weight: 700; margin-bottom: 2px; }',
      '.fert-kpi-val { font-size: 17px; font-weight: 900; color: #1e293b; line-height: 1.25; }',
      '.fert-kpi-sub { font-size: 10.5px; color: #64748b; margin-top: 2px; line-height: 1.35; }',
      '.fert-drivers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-bottom: 8px; }',
      '.fert-driver-item { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 7px; padding: 6px 8px; font-variant-numeric: tabular-nums; }',
      '.fert-subtabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin-bottom: 10px; }',
      '.fert-subtab-btn { padding: 8px 10px; border-radius: 8px; cursor: pointer; text-align: left; transition: all 0.15s ease; }',
      '.fert-subtab-title { font-size: 12.5px; font-weight: 800; line-height: 1.3; }',
      '.fert-subtab-sub { font-size: 10px; opacity: 0.85; margin-top: 1px; }',
      '.fert-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }',
      '.fert-seg-group { display: inline-flex; gap: 3px; background: #f1f5f9; padding: 3px; border-radius: 7px; border: 1px solid #e2e8f0; }',
      '.fert-seg-btn { border: none; border-radius: 5px; padding: 4px 9px; font-size: 11px; font-weight: 700; cursor: pointer; transition: all 0.12s ease; }',
      '.fert-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }',
      '.fert-chip-btn { border-radius: 999px; padding: 4px 10px; font-size: 11px; font-weight: 800; cursor: pointer; transition: transform 0.1s ease; }',
      '.fert-chip-btn:hover { transform: translateY(-1px); }',
      '.fert-period-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin-bottom: 8px; font-variant-numeric: tabular-nums; }',
      '.fert-pstat { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 7px; padding: 6px 8px; }',
      '.fert-pstat-k { font-size: 10px; color: #64748b; font-weight: 700; }',
      '.fert-pstat-v { font-size: 13px; font-weight: 900; color: #1e293b; margin-top: 1px; }',
      '.fert-pstat-s { font-size: 9.5px; color: #64748b; }',
      '.fert-hover-detail { margin-top: 8px; padding: 9px 11px; border-radius: 8px; font-size: 11px; color: #334155; }',
      '.fert-hover-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 6px; margin-top: 6px; }',
      '.fert-hover-item { background: rgba(255,255,255,0.88); border: 1px solid #e2e8f0; border-radius: 6px; padding: 5px 8px; font-variant-numeric: tabular-nums; }',
      '.fert-list-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }',
      '.fert-item-list { display: flex; flex-direction: column; gap: 6px; }',
      '.fert-item-row { display: grid; grid-template-columns: minmax(150px, 1.45fr) 64px minmax(92px, 0.9fr) 64px 64px 86px; align-items: center; gap: 8px; padding: 9px 10px; border: 1px solid #e2e8f0; border-radius: 8px; background: #fff; cursor: pointer; text-align: left; transition: background 0.12s ease, border-color 0.12s ease; font-variant-numeric: tabular-nums; }',
      '.fert-item-row:hover { background: #f8fafc; border-color: #cbd5e1; }',
      '.fert-item-row.is-selected { background: #f1f8e9; border-color: #2E7D32; box-shadow: inset 3px 0 0 #2E7D32; }',
      '.fert-item-name { font-size: 12.5px; font-weight: 800; color: #1e293b; display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }',
      '.fert-item-spec { font-size: 10px; color: #64748b; margin-top: 2px; }',
      '.fert-item-val { text-align: right; }',
      '.fert-item-val-main { font-size: 13.5px; font-weight: 900; color: #0f172a; }',
      '.fert-item-val-sub { font-size: 10px; color: #64748b; }',
      '.fert-pct-cell { text-align: right; font-size: 11.5px; font-weight: 800; white-space: nowrap; }',
      '.fert-pct-cap { display: none; font-size: 9.5px; color: #64748b; font-weight: 700; margin-right: 3px; }',
      '.fert-trend-cell { text-align: right; white-space: nowrap; }',
      '.fert-col-headers { display: grid; grid-template-columns: minmax(150px, 1.45fr) 64px minmax(92px, 0.9fr) 64px 64px 86px; gap: 8px; padding: 0 10px 5px; font-size: 10px; font-weight: 800; color: #64748b; }',
      '.fert-notices-details summary { cursor: pointer; font-size: 11px; font-weight: 700; color: #2E7D32; margin-top: 6px; user-select: none; }',
      '.fert-sources-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 10.5px; color: #64748b; margin-top: 4px; }',
      '@media (max-width: 600px) {',
      '  .fert-card { padding: 10px 11px; }',
      '  .fert-kpi-grid { grid-template-columns: 1fr; gap: 6px; }',
      '  .fert-drivers { grid-template-columns: 1fr; gap: 5px; }',
      '  .fert-subtabs { grid-template-columns: 1fr; }',
      '  .fert-period-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
      '  .fert-col-headers { display: none; }',
      '  .fert-item-row { grid-template-columns: 1fr auto; grid-template-areas: "name val" "spark trend" "pcts pcts"; gap: 5px 8px; padding: 9px 10px; }',
      '  .fert-item-main { grid-area: name; }',
      '  .fert-item-spark { grid-area: spark; }',
      '  .fert-item-val { grid-area: val; }',
      '  .fert-item-mom, .fert-item-yoy { display: inline-block; text-align: left; }',
      '  .fert-item-pcts-wrap { grid-area: pcts; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; padding-top: 3px; border-top: 1px dashed #e2e8f0; }',
      '  .fert-pct-cap { display: inline; }',
      '  .fert-trend-cell { grid-area: trend; align-self: center; }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function ensurePanelDom_() {
    ensureLoadingStyle_();
    let root = document.getElementById('marketDataRoot');
    if (root) return root;

    const modal = document.getElementById('cropMarketModal');
    if (!modal) return null;
    const card = modal.querySelector('div[style*="max-width"]') || modal.firstElementChild;
    if (!card) return null;

    root = document.createElement('div');
    root.id = 'marketDataRoot';
    root.innerHTML = [
      '<div id="marketTabBar" style="display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px 0;align-items:stretch;"></div>',
      '<div id="marketSettingsPanel" style="display:none;margin:0 0 12px 0;padding:12px;border-radius:8px;border:1px solid #cbd5e1;background:#f8fafc;"></div>',
      '<div id="marketActivePanel"',
      '  style="margin:0 0 12px 0;padding:12px;border-radius:8px;border:1px solid #ddd;">',
      '  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">',
      '    <div>',
      '      <div id="marketActiveTitle" style="font-weight:bold;font-size:14px;"></div>',
      '      <div id="marketActiveMeta" style="font-size:11px;color:#607D8B;margin-top:2px;">読み込み中...</div>',
      '    </div>',
      '    <button type="button" id="marketActiveRefresh"',
      '      style="color:#fff;border:none;border-radius:6px;padding:6px 10px;font-size:12px;font-weight:bold;cursor:pointer;">更新</button>',
      '  </div>',
      '  <div id="marketProxyBanner" style="display:none;margin-bottom:8px;padding:7px 10px;border-radius:6px;background:rgba(255,255,255,0.88);border:1px solid #cfd8dc;font-size:11px;color:#37474F;line-height:1.45;"></div>',
      '  <div id="marketActiveStatus" style="font-size:12px;color:#546E7A;margin-bottom:6px;"></div>',
      '  <div id="marketVegSection">',
      '    <div id="marketDateBar" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:8px;padding:6px 8px;border-radius:7px;background:rgba(255,255,255,0.78);border:1px solid #cfd8dc;">',
      '      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:5px;">',
      '        <span style="font-size:11px;font-weight:800;color:#455A64;">日付:</span>',
      '        <button type="button" id="marketDateBtnLatest" style="border:1px solid #cfd8dc;border-radius:999px;padding:3px 9px;font-size:11px;font-weight:700;cursor:pointer;">最新</button>',
      '        <button type="button" id="marketDateBtnYoY" style="border:1px solid #cfd8dc;border-radius:999px;padding:3px 9px;font-size:11px;font-weight:700;cursor:pointer;">📅 去年同日</button>',
      '        <input type="date" id="marketDatePicker" min="2017-01-01" style="border:1px solid #cfd8dc;border-radius:6px;padding:2px 6px;font-size:11.5px;color:#37474F;background:#fff;" />',
      '      </div>',
      '      <button type="button" id="marketCompareYoYBtn" aria-pressed="false" style="border:1px solid #cfd8dc;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:800;cursor:pointer;background:#fff;color:#455A64;">⚖️ 昨年比較</button>',
      '    </div>',
      '    <div id="marketPastDateBanner" style="display:none;margin-bottom:8px;padding:6px 10px;border-radius:6px;background:#F3E5F5;border:1px solid #CE93D8;font-size:11px;color:#4A148C;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"></div>',
      '    <div id="marketActiveComment" style="font-size:11px;color:#546E7A;margin-bottom:8px;line-height:1.4;display:none;"></div>',
      '    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">',
      '      <div style="font-size:11px;font-weight:800;color:#607D8B;">品目チップ</div>',
      '      <button type="button" id="marketChipClear"',
      '        style="border:none;background:transparent;color:#90A4AE;font-size:11px;font-weight:700;cursor:pointer;padding:2px 4px;">すべて表示</button>',
      '    </div>',
      '    <div id="marketItemChips"',
      '      style="display:flex;flex-wrap:wrap;gap:6px;max-height:7.5rem;overflow:auto;margin-bottom:8px;padding:2px 0;"></div>',
      '    <input id="marketActiveFilter" type="search" placeholder="品目・産地でさらに絞り込み"',
      '      style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #ccc;border-radius:6px;font-size:13px;margin-bottom:8px;" />',
      '    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">',
      '      <div id="marketViewSwitch" style="display:inline-flex;gap:4px;background:rgba(255,255,255,0.85);padding:3px;border-radius:8px;border:1px solid #cfd8dc;">',
      '        <button type="button" id="marketViewBtnTable" data-view="table"',
      '          style="border:none;border-radius:6px;padding:5px 10px;font-size:12px;font-weight:700;cursor:pointer;">📋 一覧表</button>',
      '        <button type="button" id="marketViewBtnChart" data-view="chart"',
      '          style="border:none;border-radius:6px;padding:5px 10px;font-size:12px;font-weight:700;cursor:pointer;">📊 グラフ</button>',
      '      </div>',
      '      <div id="marketChartSubSwitch" style="display:none;gap:4px;flex-wrap:wrap;background:rgba(255,255,255,0.85);padding:3px;border-radius:8px;border:1px solid #cfd8dc;">',
      '        <button type="button" id="marketChartTabCompare" data-chart-tab="compare"',
      '          style="border:none;border-radius:6px;padding:5px 9px;font-size:11.5px;font-weight:700;cursor:pointer;">📊 品目別比較</button>',
      '        <button type="button" id="marketChartTabHistory" data-chart-tab="history"',
      '          style="border:none;border-radius:6px;padding:5px 9px;font-size:11.5px;font-weight:700;cursor:pointer;">📈 日別推移</button>',
      '        <button type="button" id="marketChartTabForecast" data-chart-tab="forecast"',
      '          style="border:none;border-radius:6px;padding:5px 9px;font-size:11.5px;font-weight:700;cursor:pointer;">🔮 価格・市況予測</button>',
      '      </div>',
      '    </div>',
      '    <div id="marketTableWrap" style="max-height:min(48vh,400px);overflow:auto;border:1px solid #e0e0e0;border-radius:6px;background:#fff;">',
      '      <table style="width:100%;border-collapse:collapse;font-size:12px;">',
      '        <thead style="position:sticky;top:0;background:#eceff1;z-index:1;">',
      '          <tr id="marketActiveTheadRow">',
      '            <th style="text-align:left;padding:8px 6px;border-bottom:1px solid #cfd8dc;">品目</th>',
      '            <th style="text-align:right;padding:8px 6px;border-bottom:1px solid #cfd8dc;">数量</th>',
      '            <th style="text-align:right;padding:8px 6px;border-bottom:1px solid #cfd8dc;">高値</th>',
      '            <th style="text-align:right;padding:8px 6px;border-bottom:1px solid #cfd8dc;">中値</th>',
      '            <th style="text-align:right;padding:8px 6px;border-bottom:1px solid #cfd8dc;">安値</th>',
      '            <th id="marketYoYTh" style="display:none;text-align:right;padding:8px 6px;border-bottom:1px solid #cfd8dc;color:#6A1B9A;">昨年比</th>',
      '            <th style="text-align:center;padding:8px 6px;border-bottom:1px solid #cfd8dc;">市況</th>',
      '          </tr>',
      '        </thead>',
      '        <tbody id="marketActiveTbody"></tbody>',
      '      </table>',
      '    </div>',
      '    <div id="marketChartPanel" style="display:none;border:1px solid #e0e0e0;border-radius:8px;background:#fff;padding:10px;"></div>',
      '  </div>',
      '  <div id="marketFertilizerPanel" style="display:none;"></div>',
      '  <div id="marketRecommendPanel" style="display:none;"></div>',
      '  <div id="marketActiveNote" style="font-size:10px;color:#90A4AE;margin-top:6px;line-height:1.4;"></div>',
      '</div>'
    ].join('');

    card.appendChild(root);

    try { card.style.maxWidth = '860px'; } catch (e) {}

    const filter = document.getElementById('marketActiveFilter');
    if (filter && !filter.dataset.bound) {
      filter.dataset.bound = '1';
      filter.addEventListener('input', function () {
        renderActiveView_();
      });
    }
    const clearBtn = document.getElementById('marketChipClear');
    if (clearBtn && !clearBtn.dataset.bound) {
      clearBtn.dataset.bound = '1';
      clearBtn.onclick = function () {
        const reg = resolveDataRegion_(_active);
        _selectedItems[reg] = new Set();
        saveChipPrefs_();
        renderItemChips_();
        renderActiveView_();
      };
    }
    const refreshBtn = document.getElementById('marketActiveRefresh');
    if (refreshBtn && !refreshBtn.dataset.bound) {
      refreshBtn.dataset.bound = '1';
      refreshBtn.onclick = function () { loadMarket_(_active, true); };
    }
    const dateBtnLatest = document.getElementById('marketDateBtnLatest');
    if (dateBtnLatest && !dateBtnLatest.dataset.bound) {
      dateBtnLatest.dataset.bound = '1';
      dateBtnLatest.onclick = function () {
        setSelectedDate_('');
      };
    }
    const dateBtnYoY = document.getElementById('marketDateBtnYoY');
    if (dateBtnYoY && !dateBtnYoY.dataset.bound) {
      dateBtnYoY.dataset.bound = '1';
      dateBtnYoY.onclick = function () {
        const curData = getDailyData_(_active, '');
        const base = (curData && fmtDateLabel_(curData.date) !== '—') ? fmtDateLabel_(curData.date) : todayYmd_();
        const target = shiftYearsYmd_(base, -1);
        if (target) setSelectedDate_(target);
      };
    }
    const datePicker = document.getElementById('marketDatePicker');
    if (datePicker && !datePicker.dataset.bound) {
      datePicker.dataset.bound = '1';
      datePicker.max = todayYmd_();
      datePicker.onchange = function () {
        const val = String(datePicker.value || '').trim();
        setSelectedDate_(val);
      };
    }
    const cmpYoYBtn = document.getElementById('marketCompareYoYBtn');
    if (cmpYoYBtn && !cmpYoYBtn.dataset.bound) {
      cmpYoYBtn.dataset.bound = '1';
      cmpYoYBtn.onclick = function () {
        _compareYoY = !_compareYoY;
        applyActiveChrome_();
        renderActiveView_();
      };
    }
    ['marketViewBtnTable', 'marketViewBtnChart'].forEach(function (id) {
      const btn = document.getElementById(id);
      if (btn && !btn.dataset.bound) {
        btn.dataset.bound = '1';
        btn.onclick = function () { setViewMode_(btn.getAttribute('data-view')); };
      }
    });
    ['marketChartTabCompare', 'marketChartTabHistory', 'marketChartTabForecast'].forEach(function (id) {
      const btn = document.getElementById(id);
      if (btn && !btn.dataset.bound) {
        btn.dataset.bound = '1';
        btn.onclick = function () { setChartTab_(btn.getAttribute('data-chart-tab')); };
      }
    });

    renderTabBar_();
    applyActiveChrome_();
    return root;
  }

  function setSelectedDate_(ymd) {
    const clean = String(ymd || '').trim().slice(0, 10);
    _selectedDate = clean;
    applyActiveChrome_();
    if (_active === 'fertilizer' || _active === 'recommend') return;
    loadMarket_(_active, false);
  }

  function renderTabBar_() {
    const bar = document.getElementById('marketTabBar');
    if (!bar) return;
    const enabled = (_displaySettings && Array.isArray(_displaySettings.enabledMarkets) && _displaySettings.enabledMarkets.length)
      ? _displaySettings.enabledMarkets
      : DEFAULT_DISPLAY_SETTINGS.enabledMarkets;

    const marketBtns = enabled.map(function (key) {
      const conf = MARKETS[key];
      if (!conf) return '';
      const on = !_settingsOpen && _active === key;
      const busy = isDailyLoading_(key, _selectedDate);
      return '<button type="button" class="market-dyn-tab" data-market="' + esc_(key) + '"'
        + ' style="flex:1 1 auto;min-width:86px;border:' + (on ? 'none' : ('1px solid ' + conf.border)) + ';'
        + 'background:' + (on ? conf.color : '#fff') + ';color:' + (on ? '#fff' : '#37474F') + ';'
        + 'border-radius:6px;padding:7px 8px;font-size:12px;font-weight:bold;cursor:pointer;white-space:nowrap;">'
        + esc_(conf.tabLabel) + (busy ? '（読込中…）' : '') + '</button>';
    }).join('');

    const fertOn = !_settingsOpen && _active === 'fertilizer';
    const recOn = !_settingsOpen && _active === 'recommend';
    const fertBtn = '<button type="button" class="market-dyn-tab" data-market="fertilizer"'
      + ' style="flex:1 1 auto;min-width:92px;border:' + (fertOn ? 'none' : '1px solid #A5D6A7') + ';'
      + 'background:' + (fertOn ? MARKETS.fertilizer.color : '#fff') + ';color:' + (fertOn ? '#fff' : '#2E7D32') + ';'
      + 'border-radius:6px;padding:7px 8px;font-size:12px;font-weight:bold;cursor:pointer;white-space:nowrap;">'
      + '🌿 肥料価格' + (_loading.fertilizer ? '（読込中…）' : '') + '</button>';
    const recBtn = '<button type="button" class="market-dyn-tab" data-market="recommend"'
      + ' style="flex:1 1 auto;min-width:108px;border:' + (recOn ? 'none' : '1px solid #80CBC4') + ';'
      + 'background:' + (recOn ? MARKETS.recommend.color : '#fff') + ';color:' + (recOn ? '#fff' : '#00695C') + ';'
      + 'border-radius:6px;padding:7px 8px;font-size:12px;font-weight:bold;cursor:pointer;white-space:nowrap;">'
      + '🌾 売れる野菜逆算' + (_loading.recommend ? '（計算中…）' : '') + '</button>';
    const notifyBtn = (typeof window.openNotificationSettingsModal === 'function')
      ? '<button type="button" id="marketTabNotifyBtn"'
        + ' style="flex:0 0 auto;border:1px solid #ef9a9a;background:#ffebee;color:#c62828;'
        + 'border-radius:6px;padding:7px 10px;font-size:12px;font-weight:bold;cursor:pointer;white-space:nowrap;" title="天候×市場の値上がり通知設定を開く">🔔 値上がり通知</button>'
      : '';
    const gearBtn = '<button type="button" id="marketTabSettingsBtn"'
      + ' style="flex:0 0 auto;border:' + (_settingsOpen ? 'none' : '1px solid #cbd5e1') + ';'
      + 'background:' + (_settingsOpen ? '#334155' : '#f8fafc') + ';color:' + (_settingsOpen ? '#fff' : '#334155') + ';'
      + 'border-radius:6px;padding:7px 10px;font-size:12px;font-weight:bold;cursor:pointer;white-space:nowrap;" title="表示する青果市場の設定（農園共通）">⚙️ 表示設定</button>';

    bar.innerHTML = marketBtns + fertBtn + recBtn + notifyBtn + gearBtn;

    bar.querySelectorAll('.market-dyn-tab').forEach(function (btn) {
      btn.onclick = function () {
        _userPickedTabInOpen = true;
        _settingsOpen = false;
        setActiveMarket_(btn.getAttribute('data-market'));
      };
    });
    const notifyBtnEl = document.getElementById('marketTabNotifyBtn');
    if (notifyBtnEl) {
      notifyBtnEl.onclick = function () {
        if (typeof window.openNotificationSettingsModal === 'function') {
          window.openNotificationSettingsModal('market_price_surge');
        }
      };
    }
    const setBtn = document.getElementById('marketTabSettingsBtn');
    if (setBtn) {
      setBtn.onclick = function () {
        if (_settingsOpen) {
          closeSettingsPanel_();
        } else {
          openSettingsPanel_();
        }
      };
    }
  }

  function openSettingsPanel_() {
    _settingsOpen = true;
    _settingsDraft = {
      enabledMarkets: _displaySettings.enabledMarkets.slice(),
      defaultMarket: _displaySettings.defaultMarket
    };
    _settingsSearch = '';
    renderTabBar_();
    applyActiveChrome_();
    renderSettingsPanel_();
  }

  function closeSettingsPanel_() {
    _settingsOpen = false;
    _settingsDraft = null;
    renderTabBar_();
    applyActiveChrome_();
  }

  function renderSettingsPanel_() {
    const wrap = document.getElementById('marketSettingsPanel');
    if (!wrap) return;
    if (!_settingsOpen) {
      wrap.style.display = 'none';
      return;
    }
    wrap.style.display = 'block';
    const draft = _settingsDraft || {
      enabledMarkets: _displaySettings.enabledMarkets.slice(),
      defaultMarket: _displaySettings.defaultMarket
    };
    const enabledSet = new Set(draft.enabledMarkets || []);
    const q = String(_settingsSearch || '').trim().toLowerCase();

    const badgeFor = function (item) {
      if (item.sourceType === 'direct') {
        return '<span style="font-size:9.5px;padding:1px 5px;border-radius:999px;background:#FFF3E0;color:#E65100;border:1px solid #FFCC80;font-weight:700;">独自日報</span>';
      }
      if (item.sourceType === 'maff14') {
        return '<span style="font-size:9.5px;padding:1px 5px;border-radius:999px;background:#E3F2FD;color:#1565C0;border:1px solid #90CAF9;font-weight:700;">農水省14都市</span>';
      }
      const refName = (MARKETS[item.dataRegion] && MARKETS[item.dataRegion].defaultMarket) || '';
      return '<span style="font-size:9.5px;padding:1px 5px;border-radius:999px;background:#ECEFF1;color:#546E7A;border:1px solid #CFD8DC;font-weight:700;">近隣参照:' + esc_(refName) + '</span>';
    };

    const blocksHtml = MARKET_BLOCKS.map(function (blockName) {
      const items = MARKET_CATALOG.filter(function (it) {
        if (it.block !== blockName) return false;
        if (!q) return true;
        return it.prefName.toLowerCase().indexOf(q) >= 0
          || it.tabLabel.toLowerCase().indexOf(q) >= 0
          || it.title.toLowerCase().indexOf(q) >= 0
          || it.block.toLowerCase().indexOf(q) >= 0;
      });
      if (!items.length) return '';
      const rowsHtml = items.map(function (it) {
        const checked = enabledSet.has(it.key);
        const isDef = draft.defaultMarket === it.key;
        return [
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 7px;border-radius:6px;background:' + (checked ? '#fff' : '#f1f5f9') + ';border:1px solid ' + (checked ? it.border : '#e2e8f0') + ';">',
          '  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;flex:1;min-width:0;">',
          '    <input type="checkbox" class="market-set-chk" data-mkey="' + esc_(it.key) + '"' + (checked ? ' checked' : '') + ' style="accent-color:' + it.color + ';cursor:pointer;" />',
          '    <span style="font-size:12px;font-weight:700;color:#1e293b;white-space:nowrap;">' + esc_(it.prefName) + '</span>',
          badgeFor(it),
          '  </label>',
          '  <label style="display:inline-flex;align-items:center;gap:3px;font-size:10px;color:' + (isDef ? it.color : '#64748b') + ';font-weight:' + (isDef ? '800' : '600') + ';cursor:' + (checked ? 'pointer' : 'not-allowed') + ';opacity:' + (checked ? '1' : '0.45') + ';white-space:nowrap;">',
          '    <input type="radio" name="marketDefaultRadio" class="market-set-def" value="' + esc_(it.key) + '"' + (isDef ? ' checked' : '') + (checked ? '' : ' disabled') + ' /> 初期',
          '  </label>',
          '</div>'
        ].join('');
      }).join('');
      return [
        '<div style="margin-bottom:10px;">',
        '  <div style="font-size:11.5px;font-weight:800;color:#334155;margin-bottom:5px;padding-left:2px;">📍 ' + esc_(blockName) + '</div>',
        '  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:6px;">' + rowsHtml + '</div>',
        '</div>'
      ].join('');
    }).join('');

    wrap.innerHTML = [
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">',
      '  <div>',
      '    <div style="font-size:14px;font-weight:800;color:#1e293b;">⚙️ 表示する青果市場の設定（農園共通）</div>',
      '    <div style="font-size:11px;color:#64748b;margin-top:2px;">選択した市場がスタッフ全員のタブに表示されます（選択中: ' + enabledSet.size + '件）。</div>',
      '  </div>',
      '  <button type="button" id="marketSetCloseBtn" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:6px;padding:4px 10px;font-size:11.5px;font-weight:700;cursor:pointer;">閉じる</button>',
      '</div>',
      '<input type="search" id="marketSettingsSearch" value="' + esc_(_settingsSearch) + '" placeholder="🔍 都道府県名・市場名で検索（例: 愛知、福岡、北海道）"',
      '  style="width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:12.5px;margin-bottom:8px;background:#fff;" />',
      '<div style="font-size:10.5px;color:#475569;background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:6px 9px;margin-bottom:8px;line-height:1.45;">',
      '  💡 <b>独自日報</b>（東京・大阪）と<b>農水省14都市</b>（札幌・仙台・横浜・金沢・名古屋・京都・神戸・広島・高松・福岡・北九州・沖縄）は日別市況＋昨年データを直接表示します。その他35県は商圏の近い主要市場を参照表示します。',
      '</div>',
      '<div style="max-height:42vh;overflow:auto;padding-right:2px;">' + (blocksHtml || '<div style="padding:16px;text-align:center;color:#94a3b8;font-size:12px;">一致する県・市場がありません</div>') + '</div>',
      '<div id="marketSettingsMsg" style="font-size:11.5px;color:#c62828;margin-top:6px;"></div>',
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid #e2e8f0;">',
      '  <button type="button" id="marketSetResetBtn" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:6px;padding:6px 10px;font-size:11.5px;font-weight:700;cursor:pointer;">初期値に戻す（東京・大阪）</button>',
      '  <div style="display:flex;gap:8px;">',
      '    <button type="button" id="marketSetCancelBtn" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:6px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;">キャンセル</button>',
      '    <button type="button" id="marketSetSaveBtn"' + (_settingsSaving ? ' disabled' : '') + ' style="border:none;background:#1565C0;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:800;cursor:pointer;">' + (_settingsSaving ? '保存中...' : '農園共通で保存') + '</button>',
      '  </div>',
      '</div>'
    ].join('');

    const searchEl = wrap.querySelector('#marketSettingsSearch');
    if (searchEl) {
      searchEl.oninput = function () {
        _settingsSearch = searchEl.value;
        const pos = searchEl.selectionStart;
        renderSettingsPanel_();
        const nextEl = document.getElementById('marketSettingsSearch');
        if (nextEl) {
          nextEl.focus();
          try { nextEl.setSelectionRange(pos, pos); } catch (e) {}
        }
      };
    }
    wrap.querySelectorAll('.market-set-chk').forEach(function (chk) {
      chk.onchange = function () {
        const key = chk.getAttribute('data-mkey');
        const list = (draft.enabledMarkets || []).slice();
        if (chk.checked) {
          if (list.indexOf(key) < 0) list.push(key);
        } else {
          const idx = list.indexOf(key);
          if (idx >= 0) list.splice(idx, 1);
        }
        // カタログ順に整列
        const orderMap = {};
        MARKET_CATALOG.forEach(function (it, i) { orderMap[it.key] = i; });
        list.sort(function (a, b) { return (orderMap[a] || 999) - (orderMap[b] || 999); });
        draft.enabledMarkets = list;
        if (list.length && list.indexOf(draft.defaultMarket) < 0) {
          draft.defaultMarket = list[0];
        }
        _settingsDraft = draft;
        renderSettingsPanel_();
      };
    });
    wrap.querySelectorAll('.market-set-def').forEach(function (rad) {
      rad.onchange = function () {
        if (rad.checked) {
          draft.defaultMarket = rad.value;
          _settingsDraft = draft;
          renderSettingsPanel_();
        }
      };
    });
    const closeBtn = wrap.querySelector('#marketSetCloseBtn');
    const cancelBtn = wrap.querySelector('#marketSetCancelBtn');
    if (closeBtn) closeBtn.onclick = closeSettingsPanel_;
    if (cancelBtn) cancelBtn.onclick = closeSettingsPanel_;
    const resetBtn = wrap.querySelector('#marketSetResetBtn');
    if (resetBtn) {
      resetBtn.onclick = function () {
        _settingsDraft = {
          enabledMarkets: DEFAULT_DISPLAY_SETTINGS.enabledMarkets.slice(),
          defaultMarket: DEFAULT_DISPLAY_SETTINGS.defaultMarket
        };
        renderSettingsPanel_();
      };
    }
    const saveBtn = wrap.querySelector('#marketSetSaveBtn');
    if (saveBtn) {
      saveBtn.onclick = function () { saveDisplaySettingsFromPanel_(); };
    }
  }

  async function saveDisplaySettingsFromPanel_() {
    const draft = _settingsDraft;
    const msgEl = document.getElementById('marketSettingsMsg');
    if (!draft || !Array.isArray(draft.enabledMarkets) || !draft.enabledMarkets.length) {
      if (msgEl) msgEl.textContent = '表示する青果市場を1つ以上選択してください。';
      return;
    }
    _settingsSaving = true;
    renderSettingsPanel_();
    try {
      const res = await callMarketGas_('saveMarketDisplaySettings', {
        enabledMarkets: draft.enabledMarkets,
        defaultMarket: draft.defaultMarket
      });
      _displaySettings = {
        enabledMarkets: (res && Array.isArray(res.enabledMarkets) && res.enabledMarkets.length) ? res.enabledMarkets : draft.enabledMarkets.slice(),
        defaultMarket: (res && res.defaultMarket) || draft.defaultMarket
      };
      saveDisplaySettingsLocal_(_displaySettings);
      _settingsSaving = false;
      _settingsOpen = false;
      _settingsDraft = null;
      if (_active !== 'fertilizer' && _active !== 'recommend' && _displaySettings.enabledMarkets.indexOf(_active) < 0) {
        _active = _displaySettings.defaultMarket || _displaySettings.enabledMarkets[0] || 'tokyo';
      }
      renderTabBar_();
      applyActiveChrome_();
      loadMarket_(_active, false);
    } catch (err) {
      _settingsSaving = false;
      renderSettingsPanel_();
      const errEl = document.getElementById('marketSettingsMsg');
      if (errEl) {
        errEl.textContent = '保存に失敗しました: ' + String((err && err.message) || err || '');
      }
    }
  }

  async function syncDisplaySettingsFromServer_() {
    try {
      const res = await callMarketGas_('getMarketDisplaySettings', {});
      if (res && Array.isArray(res.enabledMarkets) && res.enabledMarkets.length) {
        const list = res.enabledMarkets.filter(function (k) { return !!MARKETS[k] && k !== 'fertilizer' && k !== 'recommend'; });
        if (list.length) {
          const def = list.indexOf(res.defaultMarket) >= 0 ? res.defaultMarket : list[0];
          const prevStr = JSON.stringify(_displaySettings);
          _displaySettings = { enabledMarkets: list, defaultMarket: def };
          saveDisplaySettingsLocal_(_displaySettings);
          if (!_settingsLoadedFromServer && !_userPickedTabInOpen && !_settingsOpen) {
            if (_active !== 'fertilizer' && _active !== 'recommend' && list.indexOf(_active) < 0) {
              _active = def;
            }
          }
          _settingsLoadedFromServer = true;
          if (JSON.stringify(_displaySettings) !== prevStr) {
            renderTabBar_();
            applyActiveChrome_();
            if (!_settingsOpen) loadMarket_(_active, false);
          }
        }
      }
    } catch (e) {
      // ignore if offline or unauthenticated
    }
  }

  function uniqueItemNames_(items) {
    const map = new Map();
    (items || []).forEach(function (it) {
      const name = String((it && it.name) || '').trim();
      if (!name) return;
      const qty = Number(it.qtyKg);
      const prev = map.get(name);
      if (!prev) {
        map.set(name, { name: name, qtyKg: isFinite(qty) ? qty : 0 });
      } else if (isFinite(qty)) {
        prev.qtyKg = Math.max(prev.qtyKg, qty);
      }
    });
    const list = Array.from(map.values());
    list.sort(function (a, b) {
      const ai = PRIORITY_ITEMS.indexOf(a.name);
      const bi = PRIORITY_ITEMS.indexOf(b.name);
      const ap = ai >= 0 ? ai : 999;
      const bp = bi >= 0 ? bi : 999;
      if (ap !== bp) return ap - bp;
      return (b.qtyKg - a.qtyKg) || a.name.localeCompare(b.name, 'ja');
    });
    return list.map(function (x) { return x.name; });
  }

  function toggleItemChip_(name) {
    const set = getSelectedSet_(_active);
    const key = String(name || '').trim();
    if (!key) return;
    if (set.has(key)) set.delete(key);
    else set.add(key);
    saveChipPrefs_();
    const reg = resolveDataRegion_(_active);
    if (_viewMode === 'chart' && _chartTab === 'history') {
      if (set.has(key)) {
        _historyItem[reg] = key;
      } else if (set.size > 0) {
        _historyItem[reg] = Array.from(set)[0];
      } else {
        _historyItem[reg] = key;
      }
      _historySelectedIdx = -1;
    }
    renderItemChips_();
    renderActiveView_();
  }

  function loadingStatusMessage_(key) {
    if (key === 'fertilizer') {
      return _loadingRefresh[key]
        ? '公的統計（農水省・World Bank・為替・JA全農）から最新データを同期中...'
        : '肥料価格・国際原料動向を読み込み中... しばらくお待ちください';
    }
    if (key === 'recommend') {
      return '市況実績・原価・主産地気象データから逆算モデルを計算中...';
    }
    if (_selectedDate) {
      return _selectedDate + ' 周辺の過去市況データを取得中...';
    }
    return isDailyRefreshing_(key, _selectedDate)
      ? '最新の日報データを取り込み中...（数秒〜十数秒かかります）'
      : '市況データを読み込み中... しばらくお待ちください';
  }

  function renderItemChips_() {
    const wrap = document.getElementById('marketItemChips');
    if (!wrap) return;
    const conf = MARKETS[_active];
    const data = getDailyData_(_active, _selectedDate);
    const names = uniqueItemNames_(data && data.items);
    const selected = getSelectedSet_(_active);
    const isLoad = isDailyLoading_(_active, _selectedDate);

    if (!names.length) {
      if (isLoad) {
        const color = (conf && conf.color) || '#e65100';
        const border = (conf && conf.border) || '#ffcc80';
        const placeholders = [58, 66, 52, 74, 60].map(function (w) {
          return '<span style="display:inline-block;width:' + w + 'px;height:24px;border-radius:999px;border:1px solid ' + border + ';background:rgba(255,255,255,0.75);"></span>';
        }).join('');
        wrap.innerHTML = [
          '<div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;animation:marketPulse 1.4s ease-in-out infinite;">',
          '  <span style="font-size:11px;font-weight:700;color:' + color + ';padding:4px 2px;">⏳ 品目リストを読み込み中...</span>',
          placeholders,
          '</div>'
        ].join('');
      } else {
        wrap.innerHTML = '<span style="font-size:11px;color:#90A4AE;padding:4px 2px;">品目データ読み込み後にチップが表示されます</span>';
      }
      return;
    }

    const color = (conf && conf.color) || '#e65100';
    const border = (conf && conf.border) || '#ffcc80';
    wrap.innerHTML = names.map(function (name) {
      const on = selected.has(name);
      return [
        '<button type="button" class="market-item-chip" data-item="' + esc_(name) + '"',
        '  aria-pressed="' + (on ? 'true' : 'false') + '"',
        '  style="border:1px solid ' + (on ? color : border) + ';',
        '    background:' + (on ? color : '#fff') + ';',
        '    color:' + (on ? '#fff' : '#455A64') + ';',
        '    border-radius:999px;padding:5px 10px;font-size:12px;font-weight:800;',
        '    cursor:pointer;line-height:1.2;white-space:nowrap;">',
        esc_(name),
        '</button>'
      ].join('');
    }).join('');

    wrap.querySelectorAll('.market-item-chip').forEach(function (btn) {
      btn.onclick = function () {
        toggleItemChip_(btn.getAttribute('data-item'));
      };
    });
  }

  function clearHistoryCacheForRegion_(regionKey) {
    const prefix = String(regionKey || '') + ':';
    Object.keys(_historyCache).forEach(function (k) {
      if (k.indexOf(prefix) === 0) delete _historyCache[k];
    });
    Object.keys(_yearOverviewCache).forEach(function (k) {
      if (k.indexOf(prefix) === 0) delete _yearOverviewCache[k];
    });
  }

  function setViewMode_(mode) {
    _viewMode = mode === 'chart' ? 'chart' : 'table';
    applyActiveChrome_();
    renderActiveView_();
  }

  function setChartTab_(tab) {
    _chartTab = (tab === 'history' || tab === 'forecast') ? tab : 'compare';
    applyActiveChrome_();
    renderActiveView_();
  }

  function openItemHistory_(itemName) {
    const name = String(itemName || '').trim();
    if (!name) return;
    _historyItem[resolveDataRegion_(_active)] = name;
    _historySelectedIdx = -1;
    _viewMode = 'chart';
    _chartTab = 'history';
    applyActiveChrome_();
    renderActiveView_();
  }

  function openItemForecast_(itemName) {
    const name = String(itemName || '').trim();
    if (!name) return;
    _historyItem[resolveDataRegion_(_active)] = name;
    _historySelectedIdx = -1;
    _viewMode = 'chart';
    _chartTab = 'forecast';
    applyActiveChrome_();
    renderActiveView_();
  }

  function applyActiveChrome_() {
    const conf = MARKETS[_active];
    if (!conf) return;
    const panel = document.getElementById('marketActivePanel');
    const title = document.getElementById('marketActiveTitle');
    const refresh = document.getElementById('marketActiveRefresh');
    const note = document.getElementById('marketActiveNote');
    const filter = document.getElementById('marketActiveFilter');
    const proxyBanner = document.getElementById('marketProxyBanner');
    const settingsPanel = document.getElementById('marketSettingsPanel');

    if (settingsPanel) settingsPanel.style.display = _settingsOpen ? 'block' : 'none';
    if (panel) {
      panel.style.display = _settingsOpen ? 'none' : 'block';
      panel.style.background = conf.bg;
      panel.style.borderColor = conf.border;
    }
    if (title) {
      title.textContent = conf.title;
      title.style.color = conf.color;
    }

    const isLoad = isDailyLoading_(_active, _selectedDate);
    const isRef = isDailyRefreshing_(_active, _selectedDate);
    if (refresh) {
      refresh.style.background = conf.color;
      if (isLoad) {
        const label = isRef ? '取込中...' : '読込中...';
        refresh.disabled = true;
        refresh.style.opacity = '0.75';
        refresh.style.cursor = 'wait';
        refresh.innerHTML = [
          '<span style="display:inline-flex;align-items:center;gap:5px;">',
          '  <span style="display:inline-block;width:11px;height:11px;border:2px solid rgba(255,255,255,0.4);border-top-color:#fff;border-radius:50%;animation:marketSpin 0.8s linear infinite;"></span>',
          '  <span>' + label + '</span>',
          '</span>'
        ].join('');
      } else {
        refresh.disabled = false;
        refresh.style.opacity = '1';
        refresh.style.cursor = 'pointer';
        refresh.textContent = '更新';
      }
    }
    if (note) note.textContent = conf.sourceNote || '';
    if (filter) filter.style.borderColor = conf.border;

    if (proxyBanner) {
      if (conf.sourceType === 'proxy' && conf.proxyNote) {
        proxyBanner.style.display = 'block';
        proxyBanner.style.borderColor = conf.border;
        proxyBanner.innerHTML = '<span>ℹ️ ' + esc_(conf.proxyNote) + '</span>'
          + (conf.officialUrl
            ? ' <a href="' + esc_(conf.officialUrl) + '" target="_blank" rel="noopener noreferrer" style="color:' + conf.color + ';font-weight:700;text-decoration:underline;margin-left:4px;">' + esc_(conf.prefName) + '公式市場情報↗</a>'
            : '');
      } else {
        proxyBanner.style.display = 'none';
        proxyBanner.innerHTML = '';
      }
    }

    renderTabBar_();

    const vegSec = document.getElementById('marketVegSection');
    const fertPanel = document.getElementById('marketFertilizerPanel');
    const recPanel = document.getElementById('marketRecommendPanel');
    if (vegSec) vegSec.style.display = (_active === 'fertilizer' || _active === 'recommend') ? 'none' : 'block';
    if (fertPanel) fertPanel.style.display = _active === 'fertilizer' ? 'block' : 'none';
    if (recPanel) recPanel.style.display = _active === 'recommend' ? 'block' : 'none';

    const dateBtnLatest = document.getElementById('marketDateBtnLatest');
    const dateBtnYoY = document.getElementById('marketDateBtnYoY');
    const datePicker = document.getElementById('marketDatePicker');
    const cmpYoYBtn = document.getElementById('marketCompareYoYBtn');
    const yoyTh = document.getElementById('marketYoYTh');

    if (dateBtnLatest) {
      const on = !_selectedDate;
      dateBtnLatest.style.background = on ? conf.color : '#fff';
      dateBtnLatest.style.color = on ? '#fff' : '#455A64';
      dateBtnLatest.style.borderColor = on ? conf.color : '#cfd8dc';
    }
    if (dateBtnYoY) {
      const curLatest = getDailyData_(_active, '');
      const base = (curLatest && fmtDateLabel_(curLatest.date) !== '—') ? fmtDateLabel_(curLatest.date) : todayYmd_();
      const yoyD = shiftYearsYmd_(base, -1);
      const on = !!_selectedDate && _selectedDate === yoyD;
      dateBtnYoY.style.background = on ? '#7B1FA2' : '#fff';
      dateBtnYoY.style.color = on ? '#fff' : '#6A1B9A';
      dateBtnYoY.style.borderColor = on ? '#7B1FA2' : '#CE93D8';
    }
    if (datePicker) {
      datePicker.max = todayYmd_();
      if (datePicker.value !== (_selectedDate || '')) {
        datePicker.value = _selectedDate || '';
      }
    }
    if (cmpYoYBtn) {
      cmpYoYBtn.setAttribute('aria-pressed', _compareYoY ? 'true' : 'false');
      cmpYoYBtn.style.background = _compareYoY ? '#7B1FA2' : '#fff';
      cmpYoYBtn.style.color = _compareYoY ? '#fff' : '#455A64';
      cmpYoYBtn.style.borderColor = _compareYoY ? '#7B1FA2' : '#cfd8dc';
    }
    if (yoyTh) {
      yoyTh.style.display = _compareYoY ? 'table-cell' : 'none';
    }

    const viewSwitch = document.getElementById('marketViewSwitch');
    const btnTable = document.getElementById('marketViewBtnTable');
    const btnChart = document.getElementById('marketViewBtnChart');
    const subSwitch = document.getElementById('marketChartSubSwitch');
    const btnCompare = document.getElementById('marketChartTabCompare');
    const btnHistory = document.getElementById('marketChartTabHistory');
    const btnForecast = document.getElementById('marketChartTabForecast');
    if (viewSwitch) viewSwitch.style.borderColor = conf.border;
    if (subSwitch) {
      subSwitch.style.borderColor = conf.border;
      subSwitch.style.display = _viewMode === 'chart' ? 'inline-flex' : 'none';
    }
    if (btnTable) {
      const on = _viewMode === 'table';
      btnTable.style.background = on ? conf.color : 'transparent';
      btnTable.style.color = on ? '#fff' : '#546E7A';
    }
    if (btnChart) {
      const on = _viewMode === 'chart';
      btnChart.style.background = on ? conf.color : 'transparent';
      btnChart.style.color = on ? '#fff' : '#546E7A';
    }
    if (btnCompare) {
      const on = _chartTab === 'compare';
      btnCompare.style.background = on ? conf.color : 'transparent';
      btnCompare.style.color = on ? '#fff' : '#546E7A';
    }
    if (btnHistory) {
      const on = _chartTab === 'history';
      btnHistory.style.background = on ? conf.color : 'transparent';
      btnHistory.style.color = on ? '#fff' : '#546E7A';
    }
    if (btnForecast) {
      const on = _chartTab === 'forecast';
      btnForecast.style.background = on ? conf.color : 'transparent';
      btnForecast.style.color = on ? '#fff' : '#546E7A';
    }
  }

  function renderActiveLoadingView_() {
    applyActiveChrome_();
    if (_active !== 'fertilizer' && _active !== 'recommend') renderItemChips_();
    renderActiveView_();
    setStatus_(loadingStatusMessage_(_active), false, true);
  }

  function setActiveMarket_(key) {
    if (!MARKETS[key]) return;
    _active = key;
    _historySelectedIdx = -1;
    applyActiveChrome_();
    if (isDailyLoading_(key, _selectedDate)) {
      renderActiveLoadingView_();
      return;
    }
    if (key === 'fertilizer' || key === 'recommend') {
      const ttl = key === 'fertilizer' ? FERT_CACHE_TTL_MS : AUTO_CACHE_TTL_MS;
      if (_fetchedAt[key] && (Date.now() - _fetchedAt[key] > ttl)) {
        _autoRefreshed[key] = false;
      }
    } else {
      const dk = dailyCacheKey_(resolveDataRegion_(key), _selectedDate);
      if (_fetchedAt[dk] && (Date.now() - _fetchedAt[dk] > AUTO_CACHE_TTL_MS)) {
        _autoRefreshed[dk] = false;
      }
    }
    loadMarket_(key, false);
  }

  function setStatus_(msg, isError, isLoading) {
    const el = document.getElementById('marketActiveStatus');
    if (!el) return;
    if (isLoading) {
      const conf = MARKETS[_active] || MARKETS.tokyo;
      el.setAttribute('aria-busy', 'true');
      el.style.color = conf.color;
      el.innerHTML = [
        '<div style="border:1px solid ' + conf.border + ';border-left:4px solid ' + conf.color + ';background:#fff;border-radius:6px;padding:8px 10px;">',
        '  <div style="display:flex;align-items:center;gap:8px;">',
        '    <span style="display:inline-block;width:16px;height:16px;flex:0 0 16px;border:2.5px solid ' + conf.border + ';border-top-color:' + conf.color + ';border-radius:50%;animation:marketSpin 0.8s linear infinite;"></span>',
        '    <span style="font-weight:700;font-size:12px;color:' + conf.color + ';line-height:1.4;">' + esc_(msg || '市況データを読み込み中... しばらくお待ちください') + '</span>',
        '  </div>',
        '  <div style="height:5px;background:' + conf.border + ';border-radius:999px;overflow:hidden;margin-top:6px;">',
        '    <div style="height:100%;width:35%;background:' + conf.color + ';border-radius:999px;animation:marketSlide 1.2s ease-in-out infinite;"></div>',
        '  </div>',
        '</div>'
      ].join('');
      return;
    }
    el.setAttribute('aria-busy', 'false');
    el.textContent = msg || '';
    el.style.color = isError ? '#c62828' : '#546E7A';
  }

  function getFilteredItems_(data) {
    const selected = getSelectedSet_(_active);
    const q = String((document.getElementById('marketActiveFilter') || {}).value || '')
      .trim().toLowerCase();
    let items = (data && Array.isArray(data.items)) ? data.items.slice() : [];
    if (selected.size) {
      items = items.filter(function (it) {
        return selected.has(String(it.name || '').trim());
      });
    }
    if (q) {
      items = items.filter(function (it) {
        return String(it.name || '').toLowerCase().indexOf(q) >= 0
          || String(it.origin || '').toLowerCase().indexOf(q) >= 0;
      });
    }
    return { items: items, hasFilter: !!(selected.size || q), query: q };
  }

  function renderPastDateBanner_(data) {
    const banner = document.getElementById('marketPastDateBanner');
    if (!banner) return;
    if (!_selectedDate || _active === 'fertilizer' || _active === 'recommend') {
      banner.style.display = 'none';
      banner.innerHTML = '';
      return;
    }
    const actualDate = data && data.date ? fmtDateLabel_(data.date) : _selectedDate;
    const shifted = data && data.shiftedFromHoliday && actualDate !== _selectedDate;
    const note = shifted
      ? '（指定日 ' + esc_(_selectedDate) + ' は休場のため直近営業日を表示）'
      : '';
    banner.style.display = 'flex';
    banner.innerHTML = '<span>🕰️ <b>過去データ表示中</b>: ' + esc_(actualDate) + ' ' + note + '</span>'
      + '<button type="button" id="marketPastReturnBtn" style="border:1px solid #9C27B0;background:#fff;color:#6A1B9A;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:700;cursor:pointer;">最新へ戻る</button>';
    const retBtn = document.getElementById('marketPastReturnBtn');
    if (retBtn) {
      retBtn.onclick = function () { setSelectedDate_(''); };
    }
  }

  function renderMarketMeta_() {
    const conf = MARKETS[_active];
    const data = getDailyData_(_active, _selectedDate);
    const meta = document.getElementById('marketActiveMeta');
    const commentEl = document.getElementById('marketActiveComment');
    const isLoading = isDailyLoading_(_active, _selectedDate);

    renderPastDateBanner_(data);

    if (commentEl) {
      const c = data && data.comment ? String(data.comment) : '';
      if (c) {
        commentEl.style.display = 'block';
        commentEl.textContent = '市況: ' + c;
      } else {
        commentEl.style.display = 'none';
        commentEl.textContent = '';
      }
    }

    if (!meta || !conf) return;
    if (_active === 'recommend') {
      const reg = _recState.region || 'tokyo';
      const ctx = _forecastCtxCache[reg];
      if (!ctx || !ctx.itemStats) {
        meta.textContent = isLoading ? '⏳ 市場実績・原価データを取得しています...' : '対象市場データを準備中';
        meta.style.color = isLoading ? conf.color : '#607D8B';
        meta.style.fontWeight = isLoading ? '700' : '400';
        return;
      }
      const statCnt = Object.keys(ctx.itemStats || {}).length;
      const costCnt = Object.keys(ctx.orgCost10aByCrop || {}).length;
      const mConf = MARKETS[reg];
      const mLabel = (mConf && mConf.tabLabel) || (ctx.market || reg);
      meta.style.color = '#607D8B';
      meta.style.fontWeight = '400';
      meta.textContent = mLabel + ' / 最新実績 ' + (ctx.latestDate || '平年モデル')
        + ' / 市場統計' + statCnt + '品目'
        + (costCnt ? ' / 自社原価' + costCnt + '品目連携' : ' / 標準原価モデル')
        + (isLoading ? '（🔄 更新中...）' : '');
      return;
    }
    if (_active === 'fertilizer') {
      if (!data || !Array.isArray(data.jpIndexSeries)) {
        meta.textContent = isLoading ? '⏳ 肥料・国際原料データを取得しています...' : '未読込';
        meta.style.color = isLoading ? conf.color : '#607D8B';
        meta.style.fontWeight = isLoading ? '700' : '400';
        return;
      }
      const ol = data.outlook || {};
      const parts = [];
      if (ol.latestJpYm) parts.push('国内統計 ' + ol.latestJpYm);
      if (ol.latestIntlYm) parts.push('国際原料 ' + ol.latestIntlYm);
      if (ol.latestFxRate != null) parts.push('為替 ' + Number(ol.latestFxRate).toFixed(1) + '円/$');
      if (data.importedAt) parts.push('同期 ' + fmtDateTimeLabel_(data.importedAt));
      meta.style.color = '#607D8B';
      meta.style.fontWeight = '400';
      meta.textContent = parts.join(' / ') + (isLoading ? '（🔄 最新データ取得中...）' : '');
      return;
    }

    if (!data || !Array.isArray(data.items)) {
      if (isLoading) {
        meta.textContent = '⏳ 市況データを取得しています...';
        meta.style.color = conf.color;
        meta.style.fontWeight = '700';
      } else {
        meta.textContent = '未読込';
        meta.style.color = '#607D8B';
        meta.style.fontWeight = '400';
      }
      return;
    }

    const src = data.source === 'csv' ? 'CSV取込'
      : (data.source === 'maff-seisen' ? '農水省統計'
        : (data.source === 'tokyo-fallback' || data.fallbackSource === 'tokyo' ? '代理取得(大田)'
          : (data.fromSheet || String(data.source || '').indexOf('sheet') === 0 ? '保存データ' : (data.source || ''))));
    meta.style.color = '#607D8B';
    meta.style.fontWeight = '400';
    const dateDisp = fmtDateLabel_(data.date);
    const impDisp = data.importedAt ? fmtDateTimeLabel_(data.importedAt) : '';
    meta.textContent = dateDisp + ' / ' + (data.market || conf.defaultMarket)
      + ' / ' + data.items.length + '品目'
      + (impDisp ? ' / 取込 ' + impDisp : '')
      + (src ? '（' + src + '）' : '')
      + (isLoading ? '（🔄 最新データ取得中...）' : '');
  }

  function renderActiveView_() {
    const tableWrap = document.getElementById('marketTableWrap');
    const chartPanel = document.getElementById('marketChartPanel');
    renderMarketMeta_();
    if (_active === 'fertilizer') {
      renderFertilizerPanel_();
      return;
    }
    if (_active === 'recommend') {
      renderRecommendPanel_();
      return;
    }
    renderItemChips_();
    if (_viewMode === 'chart') {
      if (tableWrap) tableWrap.style.display = 'none';
      if (chartPanel) chartPanel.style.display = 'block';
      renderChartPanel_();
    } else {
      if (chartPanel) chartPanel.style.display = 'none';
      if (tableWrap) tableWrap.style.display = 'block';
      renderActiveTable_();
    }
  }

  function buildYoYMap_(yoyData) {
    const map = {};
    if (!yoyData || !Array.isArray(yoyData.items)) return map;
    yoyData.items.forEach(function (it) {
      const k = normalizeItemMatchKey_(it.name);
      if (!k || map[k]) return;
      const mid = it.mid != null && isFinite(Number(it.mid)) ? Number(it.mid) : null;
      const unitSize = it.unitSize != null && isFinite(Number(it.unitSize)) && Number(it.unitSize) > 0 ? Number(it.unitSize) : 1;
      const perKg = mid != null ? (mid / unitSize) : null;
      map[k] = {
        name: it.name,
        mid: mid,
        unitSize: unitSize,
        perKg: perKg,
        date: yoyData.date || ''
      };
    });
    return map;
  }

  function renderActiveTable_() {
    const conf = MARKETS[_active];
    const data = getDailyData_(_active, _selectedDate);
    const tbody = document.getElementById('marketActiveTbody');
    if (!tbody || !conf) return;

    const colSpan = _compareYoY ? 7 : 6;
    const isLoading = isDailyLoading_(_active, _selectedDate);
    const isRefresh = isDailyRefreshing_(_active, _selectedDate);

    if (!data || !Array.isArray(data.items)) {
      if (isLoading) {
        const title = isRefresh ? '最新の日報データを取り込み中...' : '市況データを読み込み中...';
        tbody.innerHTML = [
          '<tr><td colspan="' + colSpan + '" style="padding:36px 16px;text-align:center;">',
          '  <div style="width:36px;height:36px;margin:0 auto 12px;border:3.5px solid ' + conf.border + ';border-top-color:' + conf.color + ';border-radius:50%;animation:marketSpin 0.8s linear infinite;"></div>',
          '  <div style="font-size:14px;font-weight:700;color:' + conf.color + ';margin-bottom:4px;">' + title + '</div>',
          '  <div style="font-size:11px;color:#78909C;line-height:1.5;">サーバーから市況データを取得しています。そのまま少々お待ちください。</div>',
          '</td></tr>'
        ].join('');
      } else {
        tbody.innerHTML = '<tr><td colspan="' + colSpan + '" style="padding:16px;text-align:center;color:#90A4AE;">データなし</td></tr>';
      }
      return;
    }

    let yoyMap = null;
    let yoyLoading = false;
    if (_compareYoY) {
      const curDate = fmtDateLabel_(data.date);
      const yoyDate = curDate && curDate !== '—' ? shiftYearsYmd_(curDate, -1) : '';
      if (yoyDate) {
        const yoyData = getDailyData_(_active, yoyDate);
        if (yoyData && Array.isArray(yoyData.items)) {
          yoyMap = buildYoYMap_(yoyData);
        } else if (isDailyLoading_(_active, yoyDate)) {
          yoyLoading = true;
        } else if (!_fetchedAt[dailyCacheKey_(resolveDataRegion_(_active), yoyDate)]) {
          yoyLoading = true;
          fetchDailyForDate_(_active, yoyDate, false, true);
        }
      }
    }

    const filtered = getFilteredItems_(data);
    const items = filtered.items;

    const loadingBannerRow = isLoading ? [
      '<tr style="background:' + conf.bg + ';border-bottom:2px solid ' + conf.border + ';">',
      '  <td colspan="' + colSpan + '" style="padding:10px 8px;">',
      '    <div style="display:flex;align-items:center;justify-content:center;gap:8px;font-size:12px;font-weight:700;color:' + conf.color + ';">',
      '      <span style="display:inline-block;width:14px;height:14px;flex:0 0 14px;border:2px solid ' + conf.border + ';border-top-color:' + conf.color + ';border-radius:50%;animation:marketSpin 0.8s linear infinite;"></span>',
      '      <span>' + (isRefresh ? '最新の日報データを取り込み中です。完了すると自動で切り替わります...' : '市況データを確認中です。完了すると自動で切り替わります...') + '</span>',
      '    </div>',
      '  </td>',
      '</tr>'
    ].join('') : '';

    if (!items.length) {
      tbody.innerHTML = loadingBannerRow + '<tr><td colspan="' + colSpan + '" style="padding:16px;text-align:center;color:#90A4AE;">該当する品目がありません</td></tr>';
      return;
    }

    const reg = resolveDataRegion_(_active);
    const hasTrendData = items.some(function (it) { return !!(it.trend && it.trend !== ''); })
      || (reg !== 'tokyo' && reg !== 'tokyo_toyosu');
    const rowOpacity = isLoading ? 'opacity:0.55;' : '';
    tbody.innerHTML = loadingBannerRow + items.map(function (it) {
      const tr = trendLabel_(it.trend);
      const unitHint = (it.unitSize != null)
        ? ('<div style="font-size:10px;color:#90A4AE;">/' + esc_(fmtNum_(it.unitSize)) + esc_(it.unit || 'kg') + '</div>')
        : '';
      const origin = it.origin
        ? ('<div style="font-size:10px;color:#78909C;">' + esc_(it.origin) + '</div>')
        : '';
      const trendCell = hasTrendData
        ? ('<td style="padding:8px 6px;text-align:center;font-weight:bold;color:' + tr.color + ';white-space:nowrap;">' + esc_(tr.text) + '</td>')
        : ('<td style="padding:8px 6px;text-align:center;color:#90A4AE;">—</td>');

      let yoyCell = '';
      if (_compareYoY) {
        if (yoyLoading) {
          yoyCell = '<td style="padding:8px 6px;text-align:right;color:#90A4AE;font-size:10.5px;">読込中…</td>';
        } else if (yoyMap) {
          const hit = yoyMap[normalizeItemMatchKey_(it.name)];
          const curMid = it.mid != null && isFinite(Number(it.mid)) ? Number(it.mid) : null;
          const curUnit = it.unitSize != null && isFinite(Number(it.unitSize)) && Number(it.unitSize) > 0 ? Number(it.unitSize) : 1;
          const curPerKg = curMid != null ? (curMid / curUnit) : null;
          if (hit && hit.perKg != null && hit.perKg > 0 && curPerKg != null) {
            const pct = ((curPerKg - hit.perKg) / hit.perKg) * 100;
            const pCol = pct >= 3 ? '#C62828' : (pct <= -3 ? '#1565C0' : '#546E7A');
            const pStr = (pct > 0 ? '+' : '') + pct.toFixed(1) + '%';
            const prevDisp = Math.round(hit.perKg * 10) / 10;
            yoyCell = '<td style="padding:8px 6px;text-align:right;white-space:nowrap;">'
              + '<div style="font-weight:800;color:' + pCol + ';font-size:11.5px;">' + esc_(pStr) + '</div>'
              + '<div style="font-size:9.5px;color:#78909C;">昨年 ' + esc_(fmtNum_(prevDisp)) + '円/kg</div>'
              + '</td>';
          } else {
            yoyCell = '<td style="padding:8px 6px;text-align:right;color:#90A4AE;font-size:11px;">—</td>';
          }
        } else {
          yoyCell = '<td style="padding:8px 6px;text-align:right;color:#90A4AE;font-size:11px;">—</td>';
        }
      }

      const histBtn = '<button type="button" class="market-row-chart-btn" data-item="' + esc_(it.name) + '" title="' + esc_(it.name) + 'の日別推移グラフを見る" style="border:1px solid ' + conf.border + ';background:' + conf.bg + ';color:' + conf.color + ';border-radius:4px;padding:1px 5px;font-size:11px;line-height:1.3;cursor:pointer;margin-left:5px;vertical-align:middle;">📈</button>';
      const forecastBtn = '<button type="button" class="market-row-forecast-btn" data-item="' + esc_(it.name) + '" title="' + esc_(it.name) + 'の6ヶ月価格・市況予測を見る" style="border:1px solid #B2DFDB;background:#E0F2F1;color:#00695C;border-radius:4px;padding:1px 5px;font-size:11px;line-height:1.3;cursor:pointer;margin-left:3px;vertical-align:middle;">🔮</button>';
      return [
        '<tr style="border-bottom:1px solid #f0f0f0;' + rowOpacity + '">',
        '  <td style="padding:8px 6px;font-weight:600;color:#37474F;">' + esc_(it.name) + histBtn + forecastBtn + origin + '</td>',
        '  <td style="padding:8px 6px;text-align:right;white-space:nowrap;">' + esc_(fmtNum_(it.qtyKg)) + '<div style="font-size:10px;color:#90A4AE;">kg</div></td>',
        '  <td style="padding:8px 6px;text-align:right;white-space:nowrap;">' + esc_(fmtYen_(it.high)) + unitHint + '</td>',
        '  <td style="padding:8px 6px;text-align:right;white-space:nowrap;">' + esc_(fmtYen_(it.mid)) + '</td>',
        '  <td style="padding:8px 6px;text-align:right;white-space:nowrap;">' + esc_(fmtYen_(it.low)) + '</td>',
        yoyCell,
        trendCell,
        '</tr>'
      ].join('');
    }).join('');

    tbody.querySelectorAll('.market-row-chart-btn').forEach(function (btn) {
      btn.onclick = function (e) {
        e.stopPropagation();
        openItemHistory_(btn.getAttribute('data-item'));
      };
    });
    tbody.querySelectorAll('.market-row-forecast-btn').forEach(function (btn) {
      btn.onclick = function (e) {
        e.stopPropagation();
        openItemForecast_(btn.getAttribute('data-item'));
      };
    });
  }

  // ==========================================
  // グラフ表示（品目別比較・日別推移）
  // ==========================================
  function normalizeUnitPrice_(rawPrice, unitSize, perKg) {
    if (rawPrice == null || rawPrice === '' || !isFinite(Number(rawPrice))) return null;
    const p = Number(rawPrice);
    if (perKg && unitSize != null && isFinite(Number(unitSize)) && Number(unitSize) > 0) {
      const v = p / Number(unitSize);
      return v < 100 ? Math.round(v * 10) / 10 : Math.round(v);
    }
    return p;
  }

  function fmtChartPrice_(val, perKg) {
    if (val == null || !isFinite(Number(val))) return '—';
    const num = Number(val);
    const str = Number.isInteger(num)
      ? num.toLocaleString('ja-JP')
      : num.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return str + (perKg ? '円/kg' : '円');
  }

  function niceStep_(rangeVal, targetTicks) {
    if (!rangeVal || !isFinite(rangeVal) || rangeVal <= 0) return 100;
    const rough = rangeVal / Math.max(1, targetTicks || 4);
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const frac = rough / pow;
    let nice;
    if (frac <= 1) nice = 1;
    else if (frac <= 2) nice = 2;
    else if (frac <= 5) nice = 5;
    else nice = 10;
    return nice * pow;
  }

  function renderChartPanel_() {
    const wrap = document.getElementById('marketChartPanel');
    const conf = MARKETS[_active];
    const data = getDailyData_(_active, _selectedDate);
    if (!wrap || !conf) return;

    if (!data || !Array.isArray(data.items)) {
      if (isDailyLoading_(_active, _selectedDate)) {
        const title = isDailyRefreshing_(_active, _selectedDate) ? '最新の日報データを取り込み中...' : '市況データを読み込み中...';
        wrap.innerHTML = [
          '<div style="padding:36px 16px;text-align:center;">',
          '  <div style="width:36px;height:36px;margin:0 auto 12px;border:3.5px solid ' + conf.border + ';border-top-color:' + conf.color + ';border-radius:50%;animation:marketSpin 0.8s linear infinite;"></div>',
          '  <div style="font-size:14px;font-weight:700;color:' + conf.color + ';margin-bottom:4px;">' + title + '</div>',
          '  <div style="font-size:11px;color:#78909C;">データ読み込み完了後にグラフを表示します。</div>',
          '</div>'
        ].join('');
      } else {
        wrap.innerHTML = '<div style="padding:24px 12px;text-align:center;color:#90A4AE;font-size:12px;">データがありません</div>';
      }
      return;
    }

    if (_chartTab === 'forecast') {
      renderForecastChart_(wrap);
    } else if (_chartTab === 'history') {
      renderHistoryChart_(wrap);
    } else {
      renderCompareChart_(wrap);
    }
  }

  function renderCompareChart_(wrap) {
    const conf = MARKETS[_active];
    const data = getDailyData_(_active, _selectedDate);
    const filtered = getFilteredItems_(data);
    let items = filtered.items.slice();
    let capNote = '';

    if (!filtered.hasFilter && items.length > 15) {
      items.sort(function (a, b) {
        return (Number(b.qtyKg) || 0) - (Number(a.qtyKg) || 0);
      });
      items = items.slice(0, 15);
      capNote = '取扱数量 上位15品目を表示中（品目チップや検索で絞り込みできます）';
    } else if (items.length > 30) {
      items = items.slice(0, 30);
      capNote = '表示上限の30品目までを描画しています';
    }

    const controlsHtml = [
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid #eceff1;">',
      '  <div style="display:inline-flex;gap:4px;background:#f5f7f8;padding:3px;border-radius:6px;border:1px solid #e0e0e0;">',
      '    <button type="button" class="market-cmp-metric-btn" data-metric="price" style="border:none;border-radius:5px;padding:4px 9px;font-size:11px;font-weight:700;cursor:pointer;background:' + (_compareMetric === 'price' ? conf.color : 'transparent') + ';color:' + (_compareMetric === 'price' ? '#fff' : '#546E7A') + ';">💴 価格レンジ</button>',
      '    <button type="button" class="market-cmp-metric-btn" data-metric="qty" style="border:none;border-radius:5px;padding:4px 9px;font-size:11px;font-weight:700;cursor:pointer;background:' + (_compareMetric === 'qty' ? conf.color : 'transparent') + ';color:' + (_compareMetric === 'qty' ? '#fff' : '#546E7A') + ';">📦 取扱数量 (kg)</button>',
      '  </div>',
      (_compareMetric === 'price'
        ? '<label style="display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:#455A64;cursor:pointer;user-select:none;"><input type="checkbox" id="marketCmpPerKg" ' + (_perKgMode ? 'checked' : '') + ' style="accent-color:' + conf.color + ';cursor:pointer;" /><span>⚖️ 1kg換算で比較</span></label>'
        : '<span style="font-size:11px;color:#78909C;">市場合計に対する割合を表示</span>'),
      '</div>'
    ].join('');

    if (!items.length) {
      wrap.innerHTML = controlsHtml + '<div style="padding:24px 12px;text-align:center;color:#90A4AE;font-size:12px;">該当する品目がありません</div>';
      bindCompareControls_(wrap);
      return;
    }

    let bodyHtml = '';
    if (_compareMetric === 'qty') {
      items.sort(function (a, b) {
        return (Number(b.qtyKg) || 0) - (Number(a.qtyKg) || 0);
      });
      const totalMarketQty = (data.items || []).reduce(function (sum, it) {
        const q = Number(it.qtyKg);
        return sum + (isFinite(q) && q > 0 ? q : 0);
      }, 0);
      const maxQty = items.reduce(function (m, it) {
        const q = Number(it.qtyKg);
        return isFinite(q) && q > m ? q : m;
      }, 0);
      const step = niceStep_(maxQty || 1000, 4);
      const scaleMax = Math.max(step, Math.ceil((maxQty || 1) / step) * step);

      const rowsHtml = items.map(function (it) {
        const q = isFinite(Number(it.qtyKg)) && Number(it.qtyKg) > 0 ? Number(it.qtyKg) : 0;
        const pct = scaleMax > 0 ? Math.max(0, Math.min(100, (q / scaleMax) * 100)) : 0;
        const share = totalMarketQty > 0 ? ((q / totalMarketQty) * 100).toFixed(1) + '%' : '';
        const originTag = it.origin ? '<span style="font-size:10px;color:#90A4AE;margin-left:4px;">' + esc_(it.origin) + '</span>' : '';
        return [
          '<div class="market-cmp-row" data-item="' + esc_(it.name) + '" title="' + esc_(it.name) + 'の日別推移を見る" style="display:flex;align-items:center;gap:8px;padding:6px 4px;border-bottom:1px solid #f2f4f5;cursor:pointer;">',
          '  <div style="flex:0 0 118px;min-width:0;">',
          '    <div style="font-size:12px;font-weight:700;color:#37474F;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc_(it.name) + ' <span style="font-size:10px;color:' + conf.color + ';">📈</span></div>',
          '    <div style="font-size:10px;color:#78909C;">' + (share ? 'シェア ' + share : '') + originTag + '</div>',
          '  </div>',
          '  <div style="flex:1;min-width:0;">',
          '    <div style="position:relative;height:16px;background:#f5f7f8;border-radius:4px;overflow:hidden;">',
          '      <div style="position:absolute;left:25%;top:0;bottom:0;border-left:1px dashed #e0e6ea;"></div>',
          '      <div style="position:absolute;left:50%;top:0;bottom:0;border-left:1px dashed #e0e6ea;"></div>',
          '      <div style="position:absolute;left:75%;top:0;bottom:0;border-left:1px dashed #e0e6ea;"></div>',
          '      <div style="height:100%;width:' + pct.toFixed(2) + '%;background:' + conf.color + ';opacity:0.82;border-radius:4px;"></div>',
          '    </div>',
          '  </div>',
          '  <div style="flex:0 0 82px;text-align:right;font-size:11px;font-weight:700;color:#37474F;white-space:nowrap;">' + esc_(fmtNum_(it.qtyKg)) + ' kg</div>',
          '</div>'
        ].join('');
      }).join('');

      bodyHtml = [
        '<div style="display:flex;align-items:center;gap:8px;padding:0 4px 4px;font-size:10px;color:#90A4AE;">',
        '  <div style="flex:0 0 118px;">品目（タップで推移）</div>',
        '  <div style="flex:1;display:flex;justify-content:space-between;"><span>0</span><span>' + esc_(fmtNum_(Math.round(scaleMax / 2))) + '</span><span>' + esc_(fmtNum_(scaleMax)) + ' kg</span></div>',
        '  <div style="flex:0 0 82px;text-align:right;">数量</div>',
        '</div>',
        '<div style="max-height:min(44vh,360px);overflow:auto;">' + rowsHtml + '</div>'
      ].join('');
    } else {
      const mapped = items.map(function (it) {
        const high = normalizeUnitPrice_(it.high, it.unitSize, _perKgMode);
        const mid = normalizeUnitPrice_(it.mid, it.unitSize, _perKgMode);
        const low = normalizeUnitPrice_(it.low, it.unitSize, _perKgMode);
        return { raw: it, high: high, mid: mid, low: low };
      }).filter(function (x) {
        return x.high != null || x.mid != null || x.low != null;
      });

      if (!mapped.length) {
        bodyHtml = '<div style="padding:20px;text-align:center;color:#90A4AE;font-size:12px;">価格データがありません</div>';
      } else {
        mapped.sort(function (a, b) {
          const va = a.mid != null ? a.mid : (a.high != null ? a.high : (a.low || 0));
          const vb = b.mid != null ? b.mid : (b.high != null ? b.high : (b.low || 0));
          return vb - va;
        });
        const maxPrice = mapped.reduce(function (m, x) {
          return Math.max(m, x.high || 0, x.mid || 0, x.low || 0);
        }, 0);
        const step = niceStep_(maxPrice || 1000, 4);
        const scaleMax = Math.max(step, Math.ceil((maxPrice || 1) / step) * step);
        const unitLabel = _perKgMode ? '円/kg' : '円';

        const legendHtml = [
          '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:6px;font-size:10px;color:#607D8B;">',
          '  <div style="display:inline-flex;align-items:center;gap:12px;">',
          '    <span style="display:inline-flex;align-items:center;gap:4px;"><span style="display:inline-block;width:16px;height:8px;border-radius:4px;background:' + conf.border + ';border:1px solid ' + conf.color + ';"></span><span>安値〜高値レンジ</span></span>',
          '    <span style="display:inline-flex;align-items:center;gap:4px;"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' + conf.color + ';"></span><span>中値</span></span>',
          '  </div>',
          '  <span>単位: ' + (_perKgMode ? '1kg換算 (円/kg)' : '取引単位あたり (円)') + '</span>',
          '</div>'
        ].join('');

        const rowsHtml = mapped.map(function (x) {
          const it = x.raw;
          const vals = [x.low, x.mid, x.high].filter(function (v) { return v != null; });
          const lo = Math.min.apply(null, vals);
          const hi = Math.max.apply(null, vals);
          const loPct = scaleMax > 0 ? Math.max(0, Math.min(100, (lo / scaleMax) * 100)) : 0;
          const hiPct = scaleMax > 0 ? Math.max(loPct, Math.min(100, (hi / scaleMax) * 100)) : 0;
          const widthPct = Math.max(1.5, hiPct - loPct);
          const midPct = x.mid != null && scaleMax > 0
            ? Math.max(0, Math.min(100, (x.mid / scaleMax) * 100))
            : null;
          const unitBadge = (!_perKgMode && it.unitSize != null)
            ? ('<span style="font-size:10px;color:#90A4AE;">/' + esc_(fmtNum_(it.unitSize)) + esc_(it.unit || 'kg') + '</span>')
            : (_perKgMode && it.unitSize == null ? '<span style="font-size:10px;color:#ef6c00;">(単位不明)</span>' : '');
          const focusVal = x.mid != null ? fmtChartPrice_(x.mid, _perKgMode) : fmtChartPrice_(hi, _perKgMode);
          return [
            '<div class="market-cmp-row" data-item="' + esc_(it.name) + '" title="' + esc_(it.name) + 'の日別推移を見る" style="padding:6px 4px;border-bottom:1px solid #f2f4f5;cursor:pointer;">',
            '  <div style="display:flex;align-items:center;gap:8px;">',
            '    <div style="flex:0 0 118px;min-width:0;">',
            '      <div style="font-size:12px;font-weight:700;color:#37474F;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc_(it.name) + ' <span style="font-size:10px;color:' + conf.color + ';">📈</span></div>',
            '      <div style="font-size:10px;color:#78909C;">' + (it.origin ? esc_(it.origin) + ' ' : '') + unitBadge + '</div>',
            '    </div>',
            '    <div style="flex:1;min-width:0;">',
            '      <div style="position:relative;height:18px;background:#f7f9fa;border-radius:4px;">',
            '        <div style="position:absolute;left:25%;top:0;bottom:0;border-left:1px dashed #e0e6ea;"></div>',
            '        <div style="position:absolute;left:50%;top:0;bottom:0;border-left:1px dashed #e0e6ea;"></div>',
            '        <div style="position:absolute;left:75%;top:0;bottom:0;border-left:1px dashed #e0e6ea;"></div>',
            '        <div style="position:absolute;top:5px;height:8px;left:' + loPct.toFixed(2) + '%;width:' + widthPct.toFixed(2) + '%;background:' + conf.border + ';border:1px solid ' + conf.color + ';border-radius:4px;box-sizing:border-box;"></div>',
            (midPct != null
              ? '<div style="position:absolute;top:4px;left:calc(' + midPct.toFixed(2) + '% - 5px);width:10px;height:10px;border-radius:50%;background:' + conf.color + ';border:1.5px solid #fff;box-shadow:0 1px 2px rgba(0,0,0,0.25);"></div>'
              : ''),
            '      </div>',
            '      <div style="font-size:10px;color:#78909C;margin-top:2px;display:flex;gap:8px;flex-wrap:wrap;">',
            '        <span>安 ' + esc_(fmtChartPrice_(x.low, _perKgMode)) + '</span>',
            '        <span style="color:' + conf.color + ';font-weight:700;">中 ' + esc_(fmtChartPrice_(x.mid, _perKgMode)) + '</span>',
            '        <span>高 ' + esc_(fmtChartPrice_(x.high, _perKgMode)) + '</span>',
            '      </div>',
            '    </div>',
            '    <div style="flex:0 0 74px;text-align:right;font-size:11px;font-weight:800;color:' + conf.color + ';white-space:nowrap;">' + esc_(focusVal) + '</div>',
            '  </div>',
            '</div>'
          ].join('');
        }).join('');

        bodyHtml = legendHtml + [
          '<div style="display:flex;align-items:center;gap:8px;padding:0 4px 4px;font-size:10px;color:#90A4AE;">',
          '  <div style="flex:0 0 118px;">品目（タップで推移）</div>',
          '  <div style="flex:1;display:flex;justify-content:space-between;"><span>0</span><span>' + esc_(fmtNum_(Math.round(scaleMax / 2))) + '</span><span>' + esc_(fmtNum_(scaleMax)) + ' ' + unitLabel + '</span></div>',
          '  <div style="flex:0 0 74px;text-align:right;">中値</div>',
          '</div>',
          '<div style="max-height:min(44vh,360px);overflow:auto;">' + rowsHtml + '</div>'
        ].join('');
      }
    }

    const noteHtml = capNote
      ? '<div style="font-size:10px;color:#90A4AE;margin-top:6px;">※ ' + esc_(capNote) + '。行をタップすると日別推移グラフを開きます。</div>'
      : '<div style="font-size:10px;color:#90A4AE;margin-top:6px;">※ 品目行をタップすると日別推移グラフを開きます。</div>';

    wrap.innerHTML = controlsHtml + bodyHtml + noteHtml;
    bindCompareControls_(wrap);
  }

  function bindCompareControls_(wrap) {
    wrap.querySelectorAll('.market-cmp-metric-btn').forEach(function (btn) {
      btn.onclick = function () {
        _compareMetric = btn.getAttribute('data-metric') === 'qty' ? 'qty' : 'price';
        renderCompareChart_(wrap);
      };
    });
    const perKgChk = wrap.querySelector('#marketCmpPerKg');
    if (perKgChk) {
      perKgChk.onchange = function () {
        _perKgMode = !!perKgChk.checked;
        renderCompareChart_(wrap);
      };
    }
    wrap.querySelectorAll('.market-cmp-row').forEach(function (row) {
      row.onclick = function () {
        openItemHistory_(row.getAttribute('data-item'));
      };
    });
  }

  function resolveHistoryTargetItem_(data) {
    const reg = resolveDataRegion_(_active);
    const names = uniqueItemNames_(data && data.items);
    const cur = String(_historyItem[reg] || '').trim();
    if (cur && (!names.length || names.indexOf(cur) >= 0)) return cur;
    const selected = Array.from(getSelectedSet_(_active));
    for (let i = 0; i < selected.length; i++) {
      if (!names.length || names.indexOf(selected[i]) >= 0) {
        _historyItem[reg] = selected[i];
        return selected[i];
      }
    }
    if (names.length) {
      _historyItem[reg] = names[0];
      return names[0];
    }
    return cur;
  }

  function aggregateHistoryByDate_(rows) {
    const byDate = new Map();
    (rows || []).forEach(function (r) {
      const dateStr = fmtDateLabel_(r && r.date);
      if (!dateStr || dateStr === '—') return;
      if (!byDate.has(dateStr)) byDate.set(dateStr, []);
      byDate.get(dateStr).push(r);
    });
    const dates = Array.from(byDate.keys()).sort();
    return dates.map(function (d) {
      const list = byDate.get(d);
      let sumQty = 0;
      let hasQty = false;
      list.forEach(function (r) {
        if (r.qtyKg != null && isFinite(Number(r.qtyKg))) {
          sumQty += Number(r.qtyKg);
          hasQty = true;
        }
      });
      let best = list[0];
      let bestScore = -1;
      list.forEach(function (r) {
        let s = 0;
        if (r.mid != null) s += 4;
        if (r.high != null) s += 1;
        if (r.low != null) s += 1;
        if (String(r.origin || '').trim() === '各地') s += 3;
        if (r.qtyKg != null && Number(r.qtyKg) > 0) s += 1;
        if (s > bestScore) {
          bestScore = s;
          best = r;
        }
      });
      return {
        date: d,
        high: best.high == null ? null : Number(best.high),
        mid: best.mid == null ? null : Number(best.mid),
        low: best.low == null ? null : Number(best.low),
        qtyKg: hasQty ? sumQty : (best.qtyKg == null ? null : Number(best.qtyKg)),
        origin: String(best.origin || ''),
        unitSize: best.unitSize == null ? null : Number(best.unitSize),
        unit: String(best.unit || 'kg'),
        trend: String(best.trend || ''),
        sourceUrl: String(best.sourceUrl || '')
      };
    });
  }

  async function ensureItemHistoryLoaded_(regionKey, marketName, itemName, days, periodKey) {
    const pKey = periodKey || String(days);
    const cacheKey = regionKey + ':' + marketName + ':' + itemName + ':' + pKey;
    const cached = _historyCache[cacheKey];
    if (cached && (Date.now() - cached.fetchedAt < HISTORY_CACHE_TTL_MS)) {
      return cached.points;
    }
    if (_historyLoadingKey === cacheKey) return null;
    _historyLoadingKey = cacheKey;
    _historyError = '';
    try {
      let res;
      if (pKey === 'lastYear') {
        const prevYear = Number(todayYmd_().slice(0, 4)) - 1;
        res = await callMarketGas_('getMarketYearOverview', {
          region: regionKey,
          market: marketName,
          year: prevYear,
          itemName: itemName,
          backfill: true
        });
      } else {
        res = await callMarketGas_('getMarketPriceHistory', {
          region: regionKey,
          market: marketName,
          itemName: itemName,
          days: days
        });
      }
      const points = aggregateHistoryByDate_(res && res.rows);
      _historyCache[cacheKey] = {
        points: points,
        backfilledMonths: Number((res && res.backfilledMonths) || 0),
        fetchedAt: Date.now()
      };
      _historyLoadingKey = '';
      if (_viewMode === 'chart' && _chartTab === 'history' && resolveDataRegion_(_active) === regionKey && _historyItem[regionKey] === itemName) {
        const wrap = document.getElementById('marketChartPanel');
        if (wrap) renderHistoryChart_(wrap);
      }
      return points;
    } catch (err) {
      _historyLoadingKey = '';
      _historyError = String((err && err.message) || err || '履歴の取得に失敗しました')
        .replace(/^Error:\s*/i, '').replace(/^Exception:\s*/i, '');
      if (_viewMode === 'chart' && _chartTab === 'history' && resolveDataRegion_(_active) === regionKey) {
        const wrap = document.getElementById('marketChartPanel');
        if (wrap) renderHistoryChart_(wrap);
      }
      return null;
    }
  }

  async function ensureYoYOverlayLoaded_(regionKey, marketName, itemName, startDate, endDate) {
    const cacheKey = regionKey + ':' + marketName + ':' + itemName + ':yoy:' + startDate + ':' + endDate;
    const cached = _historyCache[cacheKey];
    if (cached && (Date.now() - cached.fetchedAt < HISTORY_CACHE_TTL_MS)) {
      return cached.points;
    }
    if (_historyLoadingKey === cacheKey) return null;
    _historyLoadingKey = cacheKey;
    try {
      const res = await callMarketGas_('getMarketPriceHistory', {
        region: regionKey,
        market: marketName,
        itemName: itemName,
        startDate: startDate,
        endDate: endDate
      });
      let points = aggregateHistoryByDate_(res && res.rows);
      if (points.length < 2) {
        const y1 = Number(startDate.slice(0, 4));
        const y2 = Number(endDate.slice(0, 4));
        const years = y1 && y2 && y1 !== y2 ? [y1, y2] : [y2 || y1];
        let mergedRows = [];
        for (let i = 0; i < years.length; i++) {
          if (!years[i]) continue;
          const ov = await callMarketGas_('getMarketYearOverview', {
            region: regionKey,
            market: marketName,
            year: years[i],
            itemName: itemName,
            backfill: true
          }).catch(function () { return null; });
          if (ov && Array.isArray(ov.rows)) {
            mergedRows = mergedRows.concat(ov.rows);
          }
        }
        const filtered = mergedRows.filter(function (r) {
          const d = fmtDateLabel_(r && r.date);
          return d >= shiftYearsYmd_(startDate, 0) && d <= endDate;
        });
        const agg = aggregateHistoryByDate_(filtered.length ? filtered : mergedRows);
        if (agg.length > points.length) points = agg;
      }
      _historyCache[cacheKey] = { points: points, fetchedAt: Date.now() };
      _historyLoadingKey = '';
      if (_viewMode === 'chart' && _chartTab === 'history' && resolveDataRegion_(_active) === regionKey && _historyItem[regionKey] === itemName) {
        const wrap = document.getElementById('marketChartPanel');
        if (wrap) renderHistoryChart_(wrap);
      }
      return points;
    } catch (e) {
      _historyLoadingKey = '';
      _historyCache[cacheKey] = { points: [], fetchedAt: Date.now() };
      return [];
    }
  }

  function renderHistoryChart_(wrap) {
    const conf = MARKETS[_active];
    const reg = resolveDataRegion_(_active);
    const data = getDailyData_(_active, _selectedDate);
    const marketName = (data && data.market) || conf.defaultMarket;
    const itemName = resolveHistoryTargetItem_(data);
    const allNames = uniqueItemNames_(data && data.items);
    if (itemName && allNames.indexOf(itemName) < 0) allNames.unshift(itemName);
    const prevYearNum = Number(todayYmd_().slice(0, 4)) - 1;

    const q = String((document.getElementById('marketActiveFilter') || {}).value || '').trim().toLowerCase();
    let optionsHtml = '';
    if (q) {
      const matched = allNames.filter(function (n) { return n.toLowerCase().indexOf(q) >= 0; });
      const rest = allNames.filter(function (n) { return n.toLowerCase().indexOf(q) < 0; });
      if (matched.length) {
        optionsHtml += '<optgroup label="絞り込み一致">' + matched.map(function (n) {
          return '<option value="' + esc_(n) + '"' + (n === itemName ? ' selected' : '') + '>' + esc_(n) + '</option>';
        }).join('') + '</optgroup>';
      }
      if (rest.length) {
        optionsHtml += '<optgroup label="その他の品目">' + rest.map(function (n) {
          return '<option value="' + esc_(n) + '"' + (n === itemName ? ' selected' : '') + '>' + esc_(n) + '</option>';
        }).join('') + '</optgroup>';
      }
    } else {
      optionsHtml = allNames.map(function (n) {
        return '<option value="' + esc_(n) + '"' + (n === itemName ? ' selected' : '') + '>' + esc_(n) + '</option>';
      }).join('');
    }

    const periodBtns = [
      { key: '30d', days: 30, label: '30日' },
      { key: '90d', days: 90, label: '90日' },
      { key: '1y', days: 365, label: '1年' },
      { key: 'lastYear', days: 0, label: '昨年(' + prevYearNum + '年)' },
      { key: 'all', days: 0, label: '全期間' }
    ].map(function (p) {
      const on = _historyPeriodKey === p.key;
      return '<button type="button" class="market-hist-days-btn" data-pkey="' + p.key + '" data-days="' + p.days + '" style="border:none;border-radius:5px;padding:4px 7px;font-size:11px;font-weight:700;cursor:pointer;background:' + (on ? conf.color : 'transparent') + ';color:' + (on ? '#fff' : '#546E7A') + ';">' + p.label + '</button>';
    }).join('');

    const canOverlayYoY = _historyPeriodKey === '30d' || _historyPeriodKey === '90d' || _historyPeriodKey === '1y';
    const yoyChkHtml = canOverlayYoY
      ? '<label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#6A1B9A;cursor:pointer;user-select:none;"><input type="checkbox" id="marketHistOverlayYoY" ' + (_historyOverlayYoY ? 'checked' : '') + ' style="accent-color:#7B1FA2;cursor:pointer;" /><span>📅 前年同月日を重ねる</span></label>'
      : '';

    const controlsHtml = [
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid #eceff1;">',
      '  <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:170px;">',
      '    <label for="marketHistoryItemSelect" style="font-size:11px;font-weight:700;color:#607D8B;white-space:nowrap;">品目</label>',
      '    <select id="marketHistoryItemSelect" style="flex:1;min-width:120px;max-width:220px;padding:5px 8px;border:1px solid ' + conf.border + ';border-radius:6px;font-size:12px;font-weight:700;color:#37474F;background:#fff;">' + optionsHtml + '</select>',
      '  </div>',
      '  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">',
      '    <div style="display:inline-flex;gap:2px;background:#f5f7f8;padding:3px;border-radius:6px;border:1px solid #e0e0e0;flex-wrap:wrap;">' + periodBtns + '</div>',
      yoyChkHtml,
      '    <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#455A64;cursor:pointer;user-select:none;"><input type="checkbox" id="marketHistPerKg" ' + (_perKgMode ? 'checked' : '') + ' style="accent-color:' + conf.color + ';cursor:pointer;" /><span>⚖️ 1kg換算</span></label>',
      '  </div>',
      '</div>'
    ].join('');

    if (!itemName) {
      wrap.innerHTML = controlsHtml + '<div style="padding:24px 12px;text-align:center;color:#90A4AE;font-size:12px;">品目を選択してください</div>';
      bindHistoryControls_(wrap, marketName, []);
      return;
    }

    const cacheKey = reg + ':' + marketName + ':' + itemName + ':' + _historyPeriodKey;
    const cached = _historyCache[cacheKey];
    const isFresh = cached && (Date.now() - cached.fetchedAt < HISTORY_CACHE_TTL_MS);

    if (!isFresh) {
      if (_historyError) {
        wrap.innerHTML = controlsHtml + [
          '<div style="padding:20px 12px;text-align:center;color:#c62828;font-size:12px;">',
          '  <div style="margin-bottom:8px;">' + esc_(_historyError) + '</div>',
          '  <button type="button" id="marketHistRetryBtn" style="border:1px solid #c62828;background:#fff;color:#c62828;border-radius:6px;padding:5px 12px;font-size:12px;font-weight:700;cursor:pointer;">再試行</button>',
          '</div>'
        ].join('');
        bindHistoryControls_(wrap, marketName, []);
        return;
      }
      wrap.innerHTML = controlsHtml + [
        '<div style="padding:30px 12px;text-align:center;">',
        '  <div style="width:28px;height:28px;margin:0 auto 10px;border:3px solid ' + conf.border + ';border-top-color:' + conf.color + ';border-radius:50%;animation:marketSpin 0.8s linear infinite;"></div>',
        '  <div style="font-size:12px;font-weight:700;color:' + conf.color + ';">「' + esc_(itemName) + '」の' + (_historyPeriodKey === 'lastYear' ? (prevYearNum + '年データ') : '履歴データ') + 'を取得中...</div>',
        '</div>'
      ].join('');
      bindHistoryControls_(wrap, marketName, []);
      ensureItemHistoryLoaded_(reg, marketName, itemName, _historyDays, _historyPeriodKey);
      return;
    }

    const points = cached.points || [];
    if (!points.length) {
      wrap.innerHTML = controlsHtml + [
        '<div style="padding:24px 12px;text-align:center;color:#78909C;font-size:12px;">',
        '  <div>「' + esc_(itemName) + '」の履歴データが見つかりませんでした。</div>',
        (_historyPeriodKey !== 'all'
          ? '<button type="button" id="marketHistAllDaysBtn" style="margin-top:10px;border:1px solid ' + conf.color + ';background:#fff;color:' + conf.color + ';border-radius:6px;padding:5px 12px;font-size:12px;font-weight:700;cursor:pointer;">全期間で検索</button>'
          : ''),
        '</div>'
      ].join('');
      bindHistoryControls_(wrap, marketName, []);
      return;
    }

    // 前年重ね合わせデータの準備
    let yoyPoints = null;
    let yoyOverlayLoading = false;
    if (canOverlayYoY && _historyOverlayYoY && points.length) {
      const yoyStart = shiftYearsYmd_(points[0].date, -1);
      const yoyEnd = shiftYearsYmd_(points[points.length - 1].date, -1);
      const yoyKey = reg + ':' + marketName + ':' + itemName + ':yoy:' + yoyStart + ':' + yoyEnd;
      const yoyCached = _historyCache[yoyKey];
      if (yoyCached && (Date.now() - yoyCached.fetchedAt < HISTORY_CACHE_TTL_MS)) {
        yoyPoints = yoyCached.points || [];
      } else {
        yoyOverlayLoading = true;
        ensureYoYOverlayLoaded_(reg, marketName, itemName, yoyStart, yoyEnd);
      }
    }

    const mapped = points.map(function (pt) {
      let yoyMid = null;
      let yoyDate = '';
      if (yoyPoints && yoyPoints.length) {
        const targetPrev = shiftYearsYmd_(pt.date, -1);
        const targetMs = Date.parse(targetPrev + 'T12:00:00Z');
        let bestPt = null;
        let bestDiff = Infinity;
        yoyPoints.forEach(function (yp) {
          const diff = Math.abs(Date.parse(yp.date + 'T12:00:00Z') - targetMs);
          if (diff <= 16 * 86400000 && diff < bestDiff) {
            bestDiff = diff;
            bestPt = yp;
          }
        });
        if (bestPt) {
          yoyMid = normalizeUnitPrice_(bestPt.mid, bestPt.unitSize, _perKgMode);
          yoyDate = bestPt.date;
        }
      }
      return {
        date: pt.date,
        high: normalizeUnitPrice_(pt.high, pt.unitSize, _perKgMode),
        mid: normalizeUnitPrice_(pt.mid, pt.unitSize, _perKgMode),
        low: normalizeUnitPrice_(pt.low, pt.unitSize, _perKgMode),
        yoyMid: yoyMid,
        yoyDate: yoyDate,
        qtyKg: pt.qtyKg,
        origin: pt.origin,
        unitSize: pt.unitSize,
        unit: pt.unit,
        trend: pt.trend,
        sourceUrl: pt.sourceUrl
      };
    });

    const n = mapped.length;
    if (_historySelectedIdx < 0 || _historySelectedIdx >= n) {
      _historySelectedIdx = n - 1;
    }

    // 期間サマリー
    const midVals = mapped.map(function (p) { return p.mid; }).filter(function (v) { return v != null; });
    const highVals = mapped.map(function (p) { return p.high; }).filter(function (v) { return v != null; });
    const lowVals = mapped.map(function (p) { return p.low; }).filter(function (v) { return v != null; });
    let avgMid = null;
    if (midVals.length) {
      const rawAvg = midVals.reduce(function (a, b) { return a + b; }, 0) / midVals.length;
      avgMid = _perKgMode && rawAvg < 100 ? Math.round(rawAvg * 10) / 10 : Math.round(rawAvg);
    }
    const maxHigh = highVals.length ? Math.max.apply(null, highVals) : null;
    const minLow = lowVals.length ? Math.min.apply(null, lowVals) : null;

    const summaryHtml = [
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:6px;margin-bottom:8px;">',
      '  <div style="background:#fafafa;border:1px solid #eceff1;border-radius:6px;padding:6px 8px;">',
      '    <div style="font-size:10px;color:#78909C;">期間日数</div>',
      '    <div style="font-size:13px;font-weight:800;color:#37474F;">' + n + '日分</div>',
      '  </div>',
      '  <div style="background:#fafafa;border:1px solid #eceff1;border-radius:6px;padding:6px 8px;">',
      '    <div style="font-size:10px;color:#78909C;">平均中値</div>',
      '    <div style="font-size:13px;font-weight:800;color:' + conf.color + ';">' + esc_(fmtChartPrice_(avgMid, _perKgMode)) + '</div>',
      '  </div>',
      '  <div style="background:#fafafa;border:1px solid #eceff1;border-radius:6px;padding:6px 8px;">',
      '    <div style="font-size:10px;color:#78909C;">期間最高（高値）</div>',
      '    <div style="font-size:13px;font-weight:800;color:#c62828;">' + esc_(fmtChartPrice_(maxHigh, _perKgMode)) + '</div>',
      '  </div>',
      '  <div style="background:#fafafa;border:1px solid #eceff1;border-radius:6px;padding:6px 8px;">',
      '    <div style="font-size:10px;color:#78909C;">期間最低（安値）</div>',
      '    <div style="font-size:13px;font-weight:800;color:#0277bd;">' + esc_(fmtChartPrice_(minLow, _perKgMode)) + '</div>',
      '  </div>',
      '</div>'
    ].join('');

    const oneDayNote = n < 2
      ? '<div style="font-size:11px;color:#546E7A;background:' + conf.bg + ';border:1px solid ' + conf.border + ';border-radius:6px;padding:6px 10px;margin-bottom:8px;">現在1日分のデータがあります。日々の市況取込により推移線が伸びていきます。</div>'
      : (_historyPeriodKey === 'lastYear'
        ? '<div style="font-size:11px;color:#4A148C;background:#F3E5F5;border:1px solid #CE93D8;border-radius:6px;padding:6px 10px;margin-bottom:8px;">📅 ' + prevYearNum + '年の市場推移を表示しています（未保存月は各月15日前後の代表営業日から自動補完）。</div>'
        : (yoyOverlayLoading
          ? '<div style="font-size:11px;color:#6A1B9A;background:#F3E5F5;border:1px solid #CE93D8;border-radius:6px;padding:6px 10px;margin-bottom:8px;">⏳ 前年同時期のデータを取得しています...</div>'
          : ''));

    const hasYoYOverlayLine = mapped.some(function (p) { return p.yoyMid != null; });
    const legendHtml = [
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:4px;font-size:10px;color:#607D8B;">',
      '  <div style="display:inline-flex;align-items:center;gap:12px;flex-wrap:wrap;">',
      '    <span style="display:inline-flex;align-items:center;gap:4px;"><span style="display:inline-block;width:14px;border-top:2px dashed #d32f2f;"></span><span>高値</span></span>',
      '    <span style="display:inline-flex;align-items:center;gap:4px;"><span style="display:inline-block;width:14px;border-top:2.5px solid ' + conf.color + ';"></span><span>中値</span></span>',
      '    <span style="display:inline-flex;align-items:center;gap:4px;"><span style="display:inline-block;width:14px;border-top:2px dashed #0288d1;"></span><span>安値</span></span>',
      (hasYoYOverlayLine
        ? '    <span style="display:inline-flex;align-items:center;gap:4px;"><span style="display:inline-block;width:14px;border-top:2px dashed #7B1FA2;"></span><span style="color:#6A1B9A;font-weight:700;">前年同月日</span></span>'
        : ''),
      '    <span style="display:inline-flex;align-items:center;gap:4px;"><span style="display:inline-block;width:10px;height:8px;background:' + conf.color + ';opacity:0.45;border-radius:2px;"></span><span>入荷量(kg)</span></span>',
      '  </div>',
      '  <span>' + (_perKgMode ? '単位: 円/kg' : '単位: 取引単位あたり (円)') + '</span>',
      '</div>'
    ].join('');

    const svgHtml = buildHistorySvg_(mapped, conf, _historySelectedIdx);
    const detailHtml = '<div id="marketHistPointDetail" style="margin-top:6px;padding:7px 10px;border-radius:6px;background:' + conf.bg + ';border:1px solid ' + conf.border + ';font-size:11px;color:#37474F;line-height:1.5;">' + formatHistoryPointDetailHtml_(mapped[_historySelectedIdx], conf) + '</div>';

    wrap.innerHTML = controlsHtml + summaryHtml + oneDayNote + legendHtml + svgHtml + detailHtml;
    bindHistoryControls_(wrap, marketName, mapped);
  }

  function formatHistoryPointDetailHtml_(pt, conf) {
    if (!pt) return '';
    const unitInfo = (!_perKgMode && pt.unitSize != null)
      ? (' /' + fmtNum_(pt.unitSize) + (pt.unit || 'kg'))
      : (_perKgMode ? ' (1kg換算)' : '');
    const originInfo = pt.origin ? ' ｜ 産地: ' + esc_(pt.origin) : '';
    const proxyBadge = pt.sourceUrl && pt.sourceUrl.indexOf('fallback:tokyo:') === 0
      ? ' <span style="display:inline-block;background:#fff;border:1px solid ' + conf.border + ';color:' + conf.color + ';border-radius:4px;padding:0 5px;font-size:10px;font-weight:700;margin-left:4px;">大田代理</span>'
      : '';
    let yoyInfo = '';
    if (pt.yoyMid != null) {
      let diffStr = '';
      if (pt.mid != null && pt.yoyMid > 0) {
        const pct = ((pt.mid - pt.yoyMid) / pt.yoyMid) * 100;
        const pCol = pct >= 3 ? '#C62828' : (pct <= -3 ? '#1565C0' : '#546E7A');
        diffStr = ' (<strong style="color:' + pCol + ';">' + (pct > 0 ? '+' : '') + pct.toFixed(1) + '%</strong>)';
      }
      yoyInfo = ' ｜ <span style="color:#6A1B9A;">前年(' + esc_(pt.yoyDate) + '): <strong>' + esc_(fmtChartPrice_(pt.yoyMid, _perKgMode)) + '</strong>' + diffStr + '</span>';
    }
    return [
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;">',
      '  <strong>📅 ' + esc_(pt.date) + proxyBadge + '</strong>',
      '  <span>高: <strong style="color:#c62828;">' + esc_(fmtChartPrice_(pt.high, _perKgMode)) + '</strong>' +
      ' ｜ 中: <strong style="color:' + conf.color + ';">' + esc_(fmtChartPrice_(pt.mid, _perKgMode)) + '</strong>' +
      ' ｜ 安: <strong style="color:#0277bd;">' + esc_(fmtChartPrice_(pt.low, _perKgMode)) + '</strong>' + esc_(unitInfo) +
      ' ｜ 数量: <strong>' + esc_(fmtNum_(pt.qtyKg)) + ' kg</strong>' + originInfo + yoyInfo + '</span>',
      '</div>'
    ].join('');
  }

  function buildHistorySvg_(points, conf, selectedIdx) {
    const W = 640;
    const H = 315;
    const padL = 54;
    const padR = 16;
    const priceTop = 18;
    const priceBottom = 192;
    const qtyTop = 216;
    const qtyBottom = 286;
    const plotW = W - padL - padR;
    const priceH = priceBottom - priceTop;
    const qtyH = qtyBottom - qtyTop;
    const n = points.length;

    function xFor(idx) {
      if (n <= 1) return padL + plotW / 2;
      return padL + (idx / (n - 1)) * plotW;
    }

    // 価格Yスケール
    const allPrices = [];
    points.forEach(function (p) {
      if (p.high != null) allPrices.push(p.high);
      if (p.mid != null) allPrices.push(p.mid);
      if (p.low != null) allPrices.push(p.low);
      if (p.yoyMid != null) allPrices.push(p.yoyMid);
    });
    let pMinRaw = allPrices.length ? Math.min.apply(null, allPrices) : 0;
    let pMaxRaw = allPrices.length ? Math.max.apply(null, allPrices) : 1000;
    if (pMinRaw === pMaxRaw) {
      pMinRaw = Math.max(0, pMinRaw * 0.8);
      pMaxRaw = pMaxRaw > 0 ? pMaxRaw * 1.2 : 1000;
    }
    const pSpan = pMaxRaw - pMinRaw;
    const pStep = niceStep_(pSpan * 1.15, 4);
    const yMin = Math.max(0, Math.floor((pMinRaw - pSpan * 0.08) / pStep) * pStep);
    const yMax = Math.max(yMin + pStep, Math.ceil((pMaxRaw + pSpan * 0.08) / pStep) * pStep);

    function yPrice(v) {
      if (v == null || !isFinite(v)) return null;
      const ratio = (v - yMin) / (yMax - yMin || 1);
      return priceBottom - ratio * priceH;
    }

    // 数量Yスケール
    const maxQty = points.reduce(function (m, p) {
      const q = p.qtyKg != null && isFinite(p.qtyKg) ? p.qtyKg : 0;
      return q > m ? q : m;
    }, 0);
    const qStep = niceStep_(maxQty || 100, 2);
    const qMax = Math.max(qStep, Math.ceil((maxQty || 1) / qStep) * qStep);

    function yQty(q) {
      if (q == null || !isFinite(q) || q <= 0) return qtyBottom;
      return qtyBottom - (q / (qMax || 1)) * qtyH;
    }

    const parts = [];
    parts.push('<svg id="marketHistorySvg" viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;touch-action:pan-y;user-select:none;">');

    // 価格グリッド & Y軸
    let gridGuard = 0;
    for (let v = yMin; v <= yMax + pStep * 0.001; v += pStep) {
      if (++gridGuard > 20) break;
      const yy = yPrice(v);
      parts.push('<line x1="' + padL + '" y1="' + yy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yy.toFixed(1) + '" stroke="#eceff1" stroke-width="1" />');
      parts.push('<text x="' + (padL - 6) + '" y="' + (yy + 3.5).toFixed(1) + '" text-anchor="end" font-size="10" fill="#78909C">' + esc_(fmtNum_(Math.round(v * 10) / 10)) + '</text>');
    }
    parts.push('<text x="' + padL + '" y="11" font-size="10" font-weight="700" fill="#607D8B">価格 (' + (_perKgMode ? '円/kg' : '円') + ')</text>');

    // 数量エリア背景と軸
    parts.push('<rect x="' + padL + '" y="' + qtyTop + '" width="' + plotW + '" height="' + qtyH + '" fill="#fafbfc" />');
    parts.push('<line x1="' + padL + '" y1="' + qtyTop + '" x2="' + (W - padR) + '" y2="' + qtyTop + '" stroke="#eceff1" stroke-width="1" />');
    parts.push('<line x1="' + padL + '" y1="' + qtyBottom + '" x2="' + (W - padR) + '" y2="' + qtyBottom + '" stroke="#cfd8dc" stroke-width="1" />');
    parts.push('<text x="' + padL + '" y="' + (qtyTop - 5) + '" font-size="10" font-weight="700" fill="#607D8B">入荷数量 (kg)</text>');
    parts.push('<text x="' + (padL - 6) + '" y="' + (qtyTop + 8) + '" text-anchor="end" font-size="9.5" fill="#90A4AE">' + esc_(fmtNum_(qMax)) + '</text>');
    parts.push('<text x="' + (padL - 6) + '" y="' + (qtyBottom + 2) + '" text-anchor="end" font-size="9.5" fill="#90A4AE">0</text>');

    // 数量棒グラフ
    const barW = Math.min(24, Math.max(3, (plotW / Math.max(n, 1)) * 0.56));
    points.forEach(function (p, i) {
      if (p.qtyKg == null || p.qtyKg <= 0) return;
      const cx = xFor(i);
      const topY = yQty(p.qtyKg);
      const h = Math.max(1, qtyBottom - topY);
      const op = i === selectedIdx ? '0.82' : '0.42';
      parts.push('<rect class="market-hist-bar" data-idx="' + i + '" x="' + (cx - barW / 2).toFixed(1) + '" y="' + topY.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2" fill="' + conf.color + '" opacity="' + op + '" />');
    });

    // 高値〜安値レンジ帯（2点以上）
    if (n >= 2) {
      let bandPointsTop = [];
      let bandPointsBot = [];
      function flushBand() {
        if (bandPointsTop.length >= 2) {
          const polyPts = bandPointsTop.concat(bandPointsBot.slice().reverse()).join(' ');
          parts.push('<polygon points="' + polyPts + '" fill="' + conf.color + '" opacity="0.10" />');
        }
        bandPointsTop = [];
        bandPointsBot = [];
      }
      points.forEach(function (p, i) {
        const hi = p.high != null ? p.high : (p.mid != null ? p.mid : p.low);
        const lo = p.low != null ? p.low : (p.mid != null ? p.mid : p.high);
        if (hi != null && lo != null) {
          const xx = xFor(i).toFixed(1);
          bandPointsTop.push(xx + ',' + yPrice(hi).toFixed(1));
          bandPointsBot.push(xx + ',' + yPrice(lo).toFixed(1));
        } else {
          flushBand();
        }
      });
      flushBand();
    } else if (n === 1) {
      const p0 = points[0];
      const vals0 = [p0.low, p0.mid, p0.high].filter(function (v) { return v != null; });
      if (vals0.length >= 2) {
        const cx = xFor(0).toFixed(1);
        parts.push('<line x1="' + cx + '" y1="' + yPrice(Math.max.apply(null, vals0)).toFixed(1) + '" x2="' + cx + '" y2="' + yPrice(Math.min.apply(null, vals0)).toFixed(1) + '" stroke="' + conf.border + '" stroke-width="6" stroke-linecap="round" />');
      }
    }

    function drawSeries(key, stroke, width, dash, rDot) {
      let seg = [];
      function flushLine() {
        if (seg.length >= 2) {
          const dashAttr = dash ? (' stroke-dasharray="' + dash + '"') : '';
          parts.push('<polyline fill="none" stroke="' + stroke + '" stroke-width="' + width + '" stroke-linejoin="round" stroke-linecap="round"' + dashAttr + ' points="' + seg.join(' ') + '" />');
        }
        seg = [];
      }
      points.forEach(function (p, i) {
        if (p[key] != null) {
          seg.push(xFor(i).toFixed(1) + ',' + yPrice(p[key]).toFixed(1));
        } else {
          flushLine();
        }
      });
      flushLine();

      if (n <= 45) {
        points.forEach(function (p, i) {
          if (p[key] == null) return;
          parts.push('<circle cx="' + xFor(i).toFixed(1) + '" cy="' + yPrice(p[key]).toFixed(1) + '" r="' + rDot + '" fill="' + stroke + '" stroke="#fff" stroke-width="1" />');
        });
      }
    }

    drawSeries('high', '#d32f2f', '1.6', '4 3', '2.5');
    drawSeries('low', '#0288d1', '1.6', '4 3', '2.5');
    drawSeries('yoyMid', '#7B1FA2', '2.0', '5 3', '2.6');
    drawSeries('mid', conf.color, '2.6', '', '3.2');

    // X軸日付ラベル
    const labelStep = Math.max(1, Math.ceil(n / 7));
    points.forEach(function (p, i) {
      const isLast = i === n - 1;
      if (i % labelStep !== 0 && !(isLast && (n - 1) % labelStep >= Math.ceil(labelStep / 2))) return;
      const cx = xFor(i);
      const shortDate = p.date.length >= 10 ? p.date.slice(5).replace('-', '/') : p.date;
      const anchor = i === 0 && n > 1 ? 'start' : (isLast && n > 1 ? 'end' : 'middle');
      parts.push('<text x="' + cx.toFixed(1) + '" y="304" text-anchor="' + anchor + '" font-size="10" fill="#78909C">' + esc_(shortDate) + '</text>');
    });

    // 選択ポイントのクロスヘア＆ハイライトマーカー
    const selPt = points[selectedIdx] || points[n - 1];
    const selX = xFor(selectedIdx >= 0 ? selectedIdx : n - 1).toFixed(1);
    parts.push('<line id="marketHistCrosshair" x1="' + selX + '" y1="' + priceTop + '" x2="' + selX + '" y2="' + qtyBottom + '" stroke="' + conf.color + '" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.7" />');
    parts.push('<circle id="marketHistDotHigh" cx="' + selX + '" cy="' + (selPt && selPt.high != null ? yPrice(selPt.high).toFixed(1) : -20) + '" r="4.5" fill="#d32f2f" stroke="#fff" stroke-width="1.5" visibility="' + (selPt && selPt.high != null ? 'visible' : 'hidden') + '" />');
    parts.push('<circle id="marketHistDotMid" cx="' + selX + '" cy="' + (selPt && selPt.mid != null ? yPrice(selPt.mid).toFixed(1) : -20) + '" r="5.5" fill="' + conf.color + '" stroke="#fff" stroke-width="1.8" visibility="' + (selPt && selPt.mid != null ? 'visible' : 'hidden') + '" />');
    parts.push('<circle id="marketHistDotLow" cx="' + selX + '" cy="' + (selPt && selPt.low != null ? yPrice(selPt.low).toFixed(1) : -20) + '" r="4.5" fill="#0288d1" stroke="#fff" stroke-width="1.5" visibility="' + (selPt && selPt.low != null ? 'visible' : 'hidden') + '" />');

    // 当たり判定用列（ホバー/タップ）
    const slotW = n > 1 ? plotW / (n - 1) : plotW;
    points.forEach(function (p, i) {
      const cx = xFor(i);
      const xLeft = n === 1 ? padL : Math.max(padL, cx - slotW / 2);
      const xRight = n === 1 ? (padL + plotW) : Math.min(padL + plotW, cx + slotW / 2);
      const yHi = p.high != null ? yPrice(p.high).toFixed(1) : '';
      const yMi = p.mid != null ? yPrice(p.mid).toFixed(1) : '';
      const yLo = p.low != null ? yPrice(p.low).toFixed(1) : '';
      parts.push('<rect class="market-hist-hit" data-idx="' + i + '" data-cx="' + cx.toFixed(1) + '" data-yh="' + yHi + '" data-ym="' + yMi + '" data-yl="' + yLo + '" x="' + xLeft.toFixed(1) + '" y="' + priceTop + '" width="' + Math.max(1, xRight - xLeft).toFixed(1) + '" height="' + (qtyBottom - priceTop) + '" fill="transparent" style="cursor:pointer;" />');
    });

    parts.push('</svg>');
    return parts.join('');
  }

  function bindHistoryControls_(wrap, marketName, mappedPoints) {
    const conf = MARKETS[_active];
    const sel = wrap.querySelector('#marketHistoryItemSelect');
    if (sel) {
      sel.onchange = function () {
        _historyItem[resolveDataRegion_(_active)] = sel.value;
        _historySelectedIdx = -1;
        _historyError = '';
        renderHistoryChart_(wrap);
      };
    }
    wrap.querySelectorAll('.market-hist-days-btn').forEach(function (btn) {
      btn.onclick = function () {
        _historyPeriodKey = btn.getAttribute('data-pkey') || '90d';
        _historyDays = Number(btn.getAttribute('data-days')) || 0;
        _historySelectedIdx = -1;
        _historyError = '';
        renderHistoryChart_(wrap);
      };
    });
    const yoyOverlayChk = wrap.querySelector('#marketHistOverlayYoY');
    if (yoyOverlayChk) {
      yoyOverlayChk.onchange = function () {
        _historyOverlayYoY = !!yoyOverlayChk.checked;
        renderHistoryChart_(wrap);
      };
    }
    const perKgChk = wrap.querySelector('#marketHistPerKg');
    if (perKgChk) {
      perKgChk.onchange = function () {
        _perKgMode = !!perKgChk.checked;
        renderHistoryChart_(wrap);
      };
    }
    const retryBtn = wrap.querySelector('#marketHistRetryBtn');
    if (retryBtn) {
      retryBtn.onclick = function () {
        _historyError = '';
        renderHistoryChart_(wrap);
      };
    }
    const allDaysBtn = wrap.querySelector('#marketHistAllDaysBtn');
    if (allDaysBtn) {
      allDaysBtn.onclick = function () {
        _historyPeriodKey = 'all';
        _historyDays = 0;
        _historySelectedIdx = -1;
        _historyError = '';
        renderHistoryChart_(wrap);
      };
    }

    if (!mappedPoints || !mappedPoints.length) return;

    function selectPoint(idx, hitEl) {
      if (idx < 0 || idx >= mappedPoints.length) return;
      _historySelectedIdx = idx;
      const cross = wrap.querySelector('#marketHistCrosshair');
      const dotH = wrap.querySelector('#marketHistDotHigh');
      const dotM = wrap.querySelector('#marketHistDotMid');
      const dotL = wrap.querySelector('#marketHistDotLow');
      const detail = wrap.querySelector('#marketHistPointDetail');
      if (hitEl) {
        const cx = hitEl.getAttribute('data-cx');
        const yh = hitEl.getAttribute('data-yh');
        const ym = hitEl.getAttribute('data-ym');
        const yl = hitEl.getAttribute('data-yl');
        if (cross && cx) {
          cross.setAttribute('x1', cx);
          cross.setAttribute('x2', cx);
        }
        if (dotH) {
          dotH.setAttribute('cx', cx);
          if (yh) { dotH.setAttribute('cy', yh); dotH.setAttribute('visibility', 'visible'); }
          else dotH.setAttribute('visibility', 'hidden');
        }
        if (dotM) {
          dotM.setAttribute('cx', cx);
          if (ym) { dotM.setAttribute('cy', ym); dotM.setAttribute('visibility', 'visible'); }
          else dotM.setAttribute('visibility', 'hidden');
        }
        if (dotL) {
          dotL.setAttribute('cx', cx);
          if (yl) { dotL.setAttribute('cy', yl); dotL.setAttribute('visibility', 'visible'); }
          else dotL.setAttribute('visibility', 'hidden');
        }
      }
      wrap.querySelectorAll('.market-hist-bar').forEach(function (b) {
        b.setAttribute('opacity', Number(b.getAttribute('data-idx')) === idx ? '0.82' : '0.42');
      });
      if (detail) {
        detail.innerHTML = formatHistoryPointDetailHtml_(mappedPoints[idx], conf);
      }
    }

    wrap.querySelectorAll('.market-hist-hit').forEach(function (hit) {
      const idx = Number(hit.getAttribute('data-idx'));
      hit.addEventListener('mouseenter', function () { selectPoint(idx, hit); });
      hit.addEventListener('click', function () { selectPoint(idx, hit); });
    });
  }

  // ==========================================
  // 肥料価格・国際原料動向タブ描画
  // ==========================================
  function fmtPctBadge_(pct) {
    if (pct == null || !isFinite(Number(pct))) return '—';
    const n = Number(pct);
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }

  function pctColor_(pct) {
    if (pct == null || !isFinite(Number(pct))) return '#78909C';
    const n = Number(pct);
    if (n >= 3) return '#C62828';
    if (n > 0) return '#E65100';
    if (n <= -3) return '#1565C0';
    if (n < 0) return '#0277BD';
    return '#546E7A';
  }

  function fertTrendBadgeInfo_(momPct, yoyPct) {
    const ref = yoyPct != null && isFinite(Number(yoyPct)) ? Number(yoyPct) : (momPct != null ? Number(momPct) : 0);
    if (ref >= 6) return { text: '▲ 上昇', color: '#C62828', bg: '#FFEBEE' };
    if (ref >= 2) return { text: '△ やや上昇', color: '#E65100', bg: '#FFF3E0' };
    if (ref <= -6) return { text: '▼ 下落', color: '#1565C0', bg: '#E3F2FD' };
    if (ref <= -2) return { text: '▽ やや下落', color: '#0277BD', bg: '#E1F5FE' };
    return { text: '→ 横ばい', color: '#455A64', bg: '#ECEFF1' };
  }

  function getActiveFertSeriesList_(data) {
    if (!data) return [];
    if (_fertSubTab === 'intl') {
      return Array.isArray(data.intlRawSeries) ? data.intlRawSeries : [];
    }
    if (_fertDomesticMetric === 'retail' && Array.isArray(data.jpRetailSeries) && data.jpRetailSeries.length) {
      return data.jpRetailSeries;
    }
    return Array.isArray(data.jpIndexSeries) ? data.jpIndexSeries : [];
  }

  function slicePointsByPeriod_(points, months) {
    const arr = Array.isArray(points) ? points : [];
    if (!months || months <= 0 || arr.length <= months) return arr;
    return arr.slice(arr.length - months);
  }

  function fertPointDisplayVal_(pt) {
    if (!pt) return null;
    if (_fertSubTab === 'intl' && _fertIntlCurrency === 'jpy') {
      return pt.jpyValue != null && isFinite(Number(pt.jpyValue)) ? Number(pt.jpyValue) : null;
    }
    return pt.value != null && isFinite(Number(pt.value)) ? Number(pt.value) : null;
  }

  function fmtFertValue_(val) {
    if (val == null || !isFinite(Number(val))) return '—';
    const n = Number(val);
    if (_fertSubTab === 'intl') {
      if (_fertIntlCurrency === 'jpy') {
        return Math.round(n).toLocaleString('ja-JP') + '円/t';
      }
      return '$' + Math.round(n).toLocaleString('ja-JP') + '/t';
    }
    if (_fertDomesticMetric === 'retail') {
      return Math.round(n).toLocaleString('ja-JP') + '円';
    }
    return n.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }

  function fertUnitLabel_() {
    if (_fertSubTab === 'intl') {
      return _fertIntlCurrency === 'jpy' ? '円/トン（為替換算）' : 'USD/トン';
    }
    return _fertDomesticMetric === 'retail' ? '円/20kg袋（参考換算）' : '価格指数（令和2年=100）';
  }

  function fmtFertAxisVal_(v) {
    const n = Number(v);
    if (!isFinite(n)) return '0';
    if (_fertSubTab === 'intl') {
      if (_fertIntlCurrency === 'jpy') {
        if (Math.abs(n) >= 10000) {
          const man = Math.round((n / 10000) * 10) / 10;
          return man + '万';
        }
        return Math.round(n).toLocaleString('ja-JP') + '円';
      }
      return '$' + Math.round(n).toLocaleString('ja-JP');
    }
    if (_fertDomesticMetric === 'retail') {
      return Math.round(n).toLocaleString('ja-JP') + '円';
    }
    return fmtNum_(Math.round(n * 10) / 10);
  }

  function buildFertGaugeHtml_(pressureCode) {
    const steps = [
      { code: 'strong_down', label: '大幅下落', color: '#1565C0' },
      { code: 'down', label: 'やや下落', color: '#0288D1' },
      { code: 'flat', label: '横ばい', color: '#607D8B' },
      { code: 'up', label: 'やや上昇', color: '#EF6C00' },
      { code: 'strong_up', label: '大幅上昇', color: '#C62828' }
    ];
    const activeCode = pressureCode || 'flat';
    const segs = steps.map(function (st) {
      const on = st.code === activeCode;
      return '<div class="fert-gauge-seg' + (on ? ' is-active' : '') + '" style="background:' + st.color + ';color:' + st.color + ';"></div>';
    }).join('');
    const labels = steps.map(function (st) {
      const on = st.code === activeCode;
      return '<span class="' + (on ? 'is-active' : '') + '" style="' + (on ? 'color:' + st.color + ';' : '') + '">' + st.label + '</span>';
    }).join('');
    return [
      '<div class="fert-gauge" aria-label="価格改定圧力メーター">',
      '  <div class="fert-gauge-track">' + segs + '</div>',
      '  <div class="fert-gauge-labels">' + labels + '</div>',
      '</div>'
    ].join('');
  }

  function buildFertSparklineSvg_(points, color, useJpy) {
    const arr = slicePointsByPeriod_(points, 12);
    const vals = [];
    arr.forEach(function (pt) {
      const v = useJpy
        ? (pt && pt.jpyValue != null && isFinite(Number(pt.jpyValue)) ? Number(pt.jpyValue) : null)
        : (pt && pt.value != null && isFinite(Number(pt.value)) ? Number(pt.value) : null);
      if (v != null) vals.push(v);
    });
    if (vals.length < 2) {
      return '<svg width="56" height="20" viewBox="0 0 56 20" aria-hidden="true"><line x1="2" y1="10" x2="54" y2="10" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="2 2"/></svg>';
    }
    const minV = Math.min.apply(null, vals);
    const maxV = Math.max.apply(null, vals);
    const span = maxV - minV;
    const W = 56;
    const H = 20;
    const padX = 3;
    const padY = 3;
    const coords = vals.map(function (v, idx) {
      const x = padX + (idx / (vals.length - 1)) * (W - padX * 2);
      const y = span > 0
        ? (padY + (1 - (v - minV) / span) * (H - padY * 2))
        : (H / 2);
      return { x: x.toFixed(1), y: y.toFixed(1) };
    });
    const poly = coords.map(function (c) { return c.x + ',' + c.y; }).join(' ');
    const last = coords[coords.length - 1];
    return [
      '<svg width="56" height="20" viewBox="0 0 56 20" aria-hidden="true" style="display:block;">',
      '  <polyline fill="none" stroke="' + esc_(color || '#2E7D32') + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="' + poly + '" />',
      '  <circle cx="' + last.x + '" cy="' + last.y + '" r="2.3" fill="' + esc_(color || '#2E7D32') + '" />',
      '</svg>'
    ].join('');
  }

  function getSortedFertSeries_(seriesList) {
    const arr = (seriesList || []).slice();
    if (_fertSortMode === 'yoy_desc' || _fertSortMode === 'yoy_asc') {
      arr.sort(function (a, b) {
        const pa = (a.points && a.points.length) ? a.points[a.points.length - 1] : null;
        const pb = (b.points && b.points.length) ? b.points[b.points.length - 1] : null;
        const ya = (pa && pa.yoyPct != null && isFinite(Number(pa.yoyPct))) ? Number(pa.yoyPct) : -9999;
        const yb = (pb && pb.yoyPct != null && isFinite(Number(pb.yoyPct))) ? Number(pb.yoyPct) : -9999;
        if (_fertSortMode === 'yoy_desc') return yb - ya;
        const yaAsc = (pa && pa.yoyPct != null && isFinite(Number(pa.yoyPct))) ? Number(pa.yoyPct) : 9999;
        const ybAsc = (pb && pb.yoyPct != null && isFinite(Number(pb.yoyPct))) ? Number(pb.yoyPct) : 9999;
        return yaAsc - ybAsc;
      });
    }
    return arr;
  }

  function formatFertSecondaryVal_(itemCode, data) {
    if (!data) return '';
    if (_fertSubTab === 'intl') {
      const ser = (data.intlRawSeries || []).filter(function (s) { return s.itemCode === itemCode; })[0];
      const pt = ser && ser.points && ser.points.length ? ser.points[ser.points.length - 1] : null;
      if (!pt) return '';
      if (_fertIntlCurrency === 'jpy') {
        return pt.value != null && isFinite(Number(pt.value))
          ? ('$' + Math.round(Number(pt.value)).toLocaleString('ja-JP') + '/t')
          : '';
      }
      return pt.jpyValue != null && isFinite(Number(pt.jpyValue))
        ? (Math.round(Number(pt.jpyValue)).toLocaleString('ja-JP') + '円/t')
        : '';
    }
    if (_fertDomesticMetric === 'retail') {
      const idxSer = (data.jpIndexSeries || []).filter(function (s) { return s.itemCode === itemCode; })[0];
      const pt = idxSer && idxSer.points && idxSer.points.length ? idxSer.points[idxSer.points.length - 1] : null;
      return pt && pt.value != null && isFinite(Number(pt.value))
        ? ('指数 ' + Number(pt.value).toFixed(1))
        : '';
    }
    const retSer = (data.jpRetailSeries || []).filter(function (s) { return s.itemCode === itemCode; })[0];
    const pt = retSer && retSer.points && retSer.points.length ? retSer.points[retSer.points.length - 1] : null;
    return pt && pt.value != null && isFinite(Number(pt.value))
      ? ('目安 ' + Math.round(Number(pt.value)).toLocaleString('ja-JP') + '円')
      : '';
  }

  function buildFertOutlookCardHtml_(data, conf) {
    const ol = (data && data.outlook) || {};
    const compChg = ol.compositeChangePct3mVs6m;
    const compYoy = ol.compositeChangePctYoy;
    const fxChg = ol.fxChangePct3mVs6m;
    const fxRateTxt = ol.latestFxRate != null ? (Number(ol.latestFxRate).toFixed(1) + '円/$') : '—';
    const fxHint = fxChg != null && isFinite(Number(fxChg))
      ? (Number(fxChg) >= 1.5 ? '円安傾向（輸入高要因）' : (Number(fxChg) <= -1.5 ? '円高傾向（輸入安要因）' : '為替は比較的安定'))
      : '3ヶ月平均比';

    // 国内代表指標（肥料総合指数 + 高度化成20kg目安）
    const totalSer = (data.jpIndexSeries || []).filter(function (s) { return s.itemCode === 'fert_total'; })[0];
    const totalLast = totalSer && totalSer.points && totalSer.points.length ? totalSer.points[totalSer.points.length - 1] : null;
    const totalValTxt = totalLast && totalLast.value != null ? Number(totalLast.value).toFixed(1) : '—';
    const totalYoyTxt = totalLast ? fmtPctBadge_(totalLast.yoyPct) : '—';
    const totalMomTxt = totalLast ? fmtPctBadge_(totalLast.momPct) : '—';
    const highSer = (data.jpRetailSeries || []).filter(function (s) { return s.itemCode === 'high_analysis_compound'; })[0];
    const highLast = highSer && highSer.points && highSer.points.length ? highSer.points[highSer.points.length - 1] : null;
    const highSub = highLast && highLast.value != null
      ? ('高度化成目安 ' + Math.round(Number(highLast.value)).toLocaleString('ja-JP') + '円/20kg')
      : ('対象月 ' + (ol.latestJpYm || '—'));

    const comps = Array.isArray(ol.components) ? ol.components : [];
    const driversHtml = comps.length ? [
      '<div style="font-size:10.5px;font-weight:800;color:#475569;margin-bottom:5px;">構成原料の足元動向（円換算コスト寄与）</div>',
      '<div class="fert-drivers">',
      comps.map(function (c) {
        const tonTxt = c.latestJpyPerTon != null ? (Math.round(Number(c.latestJpyPerTon)).toLocaleString('ja-JP') + '円/t') : '—';
        const chg = c.changePct3mVs6m;
        return [
          '<div class="fert-driver-item">',
          '  <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;">',
          '    <span style="font-size:11px;font-weight:800;color:#1e293b;">' + esc_(c.name) + '</span>',
          '    <span style="font-size:10px;background:#f1f5f9;color:#475569;border-radius:4px;padding:1px 5px;font-weight:700;">比重' + esc_(c.weightPct) + '%</span>',
          '  </div>',
          '  <div style="display:flex;align-items:baseline;justify-content:space-between;gap:4px;margin-top:3px;">',
          '    <span style="font-size:11.5px;font-weight:700;color:#334155;">' + esc_(tonTxt) + '</span>',
          '    <span style="font-size:11.5px;font-weight:900;color:' + pctColor_(chg) + ';">' + esc_(fmtPctBadge_(chg)) + '</span>',
          '  </div>',
          '</div>'
        ].join('');
      }).join(''),
      '</div>'
    ].join('') : '';

    return [
      '<div class="fert-card fert-outlook-card" style="border-color:' + (ol.pressureBorder || conf.border) + ';border-left-color:' + (ol.pressureColor || conf.color) + ';">',
      '  <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;">',
      '    <div>',
      '      <div style="font-size:10.5px;color:#64748b;font-weight:700;">現在: ' + esc_(ol.currentSeasonLabel || '—') + (ol.currentSeasonPeriod ? ('（' + esc_(ol.currentSeasonPeriod) + '）') : '') + '</div>',
      '      <div style="font-size:14.5px;font-weight:900;color:#0f172a;margin-top:1px;">🔮 次期見通し：' + esc_(ol.nextSeasonLabel || '次期') + (ol.nextSeasonPeriod ? (' <span style="font-size:11px;font-weight:700;color:#64748b;">(' + esc_(ol.nextSeasonPeriod) + ')</span>') : '') + '</div>',
      '    </div>',
      '    <span style="display:inline-flex;align-items:center;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:900;color:' + (ol.pressureColor || conf.color) + ';background:' + (ol.pressureBg || conf.bg) + ';border:1px solid ' + (ol.pressureBorder || conf.border) + ';">' + esc_(ol.pressureBadge || '→ 横ばい圏') + '</span>',
      '  </div>',
      buildFertGaugeHtml_(ol.pressureCode),
      '  <div class="fert-kpi-grid">',
      '    <div class="fert-kpi">',
      '      <div class="fert-kpi-label">国内肥料 総合指数 <span style="font-weight:600;">(' + esc_(ol.latestJpYm || '—') + ')</span></div>',
      '      <div class="fert-kpi-val">' + esc_(totalValTxt) + ' <span style="font-size:11px;font-weight:800;color:' + pctColor_(totalLast && totalLast.yoyPct) + ';">前年比 ' + esc_(totalYoyTxt) + '</span></div>',
      '      <div class="fert-kpi-sub">前月比 ' + esc_(totalMomTxt) + ' ／ ' + esc_(highSub) + '</div>',
      '    </div>',
      '    <div class="fert-kpi">',
      '      <div class="fert-kpi-label">国際原料(円) 3ヶ月変化</div>',
      '      <div class="fert-kpi-val" style="color:' + pctColor_(compChg) + ';">' + esc_(fmtPctBadge_(compChg)) + '</div>',
      '      <div class="fert-kpi-sub">前期3ヶ月平均比 ／ 前年同月比 <strong style="color:' + pctColor_(compYoy) + ';">' + esc_(fmtPctBadge_(compYoy)) + '</strong></div>',
      '    </div>',
      '    <div class="fert-kpi">',
      '      <div class="fert-kpi-label">為替 USD/JPY <span style="font-weight:600;">(' + esc_(ol.latestFxYm || '—') + ')</span></div>',
      '      <div class="fert-kpi-val">' + esc_(fxRateTxt) + ' <span style="font-size:11px;font-weight:800;color:' + pctColor_(fxChg) + ';">(' + esc_(fmtPctBadge_(fxChg)) + ')</span></div>',
      '      <div class="fert-kpi-sub">' + esc_(fxHint) + '</div>',
      '    </div>',
      '  </div>',
      driversHtml,
      '  <div style="font-size:11px;color:#475569;line-height:1.5;background:#f8fafc;border-radius:6px;padding:6px 9px;">💡 ' + esc_(ol.summaryText || '') + '</div>',
      '</div>'
    ].join('');
  }

  function buildFertNoticesCardHtml_(data) {
    const notices = Array.isArray(data && data.zennohNotices) ? data.zennohNotices : [];
    if (!notices.length) return '';
    const renderNotice = function (n, idx) {
      return [
        '<div style="padding:' + (idx === 0 ? '0' : '6px 0 0') + ';' + (idx > 0 ? 'border-top:1px dashed #e2e8f0;margin-top:6px;' : '') + 'font-size:11.5px;line-height:1.45;color:#334155;">',
        '  <div style="display:flex;align-items:center;flex-wrap:wrap;gap:5px;">',
        '    <span style="display:inline-block;background:#E8F5E9;border:1px solid #C8E6C9;color:#2E7D32;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:800;">' + esc_(n.season || '肥料') + '</span>',
        '    <span style="font-size:10.5px;color:#64748b;">' + esc_(n.date || '') + '</span>',
        '    <a href="' + esc_(n.url || 'https://www.zennoh.or.jp/press/') + '" target="_blank" rel="noopener" style="color:#1565C0;font-weight:800;text-decoration:underline;">' + esc_(n.title) + '</a>',
        '  </div>',
        (n.summary ? '<div style="font-size:11px;color:#475569;margin-top:3px;padding-left:2px;">' + esc_(n.summary) + '</div>' : ''),
        '</div>'
      ].join('');
    };
    const latestHtml = renderNotice(notices[0], 0);
    const olderHtml = notices.length > 1
      ? [
        '<details class="fert-notices-details">',
        '  <summary>過去の発表を表示（他' + (notices.length - 1) + '件）</summary>',
        '  <div style="margin-top:6px;">' + notices.slice(1).map(function (n, i) { return renderNotice(n, i + 1); }).join('') + '</div>',
        '</details>'
      ].join('')
      : '';
    return [
      '<div class="fert-card">',
      '  <div style="font-size:12px;font-weight:900;color:#2E7D32;margin-bottom:6px;">📢 JA全農 肥料価格発表</div>',
      latestHtml,
      olderHtml,
      '</div>'
    ].join('');
  }

  function renderFertilizerPanel_() {
    const wrap = document.getElementById('marketFertilizerPanel');
    const conf = MARKETS.fertilizer;
    const data = _cache.fertilizer;
    if (!wrap || !conf) return;

    const isLoading = !!_loading.fertilizer;
    const isRefresh = !!_loadingRefresh.fertilizer;

    if (!data || !Array.isArray(data.jpIndexSeries)) {
      if (isLoading) {
        wrap.innerHTML = [
          '<div class="fert-card" style="border-color:' + conf.border + ';padding:36px 16px;text-align:center;">',
          '  <div style="width:36px;height:36px;margin:0 auto 12px;border:3.5px solid ' + conf.border + ';border-top-color:' + conf.color + ';border-radius:50%;animation:marketSpin 0.8s linear infinite;"></div>',
          '  <div style="font-size:14px;font-weight:700;color:' + conf.color + ';margin-bottom:4px;">' + (isRefresh ? '公的統計・国際原料データを同期中...' : '肥料価格データを読み込み中...') + '</div>',
          '  <div style="font-size:11px;color:#78909C;line-height:1.5;">農水省「農業物価統計調査」・World Bank・為替・JA全農の情報を整理しています。</div>',
          '</div>'
        ].join('');
      } else {
        wrap.innerHTML = '<div class="fert-card" style="padding:24px 12px;text-align:center;color:#90A4AE;font-size:12px;">肥料価格データがありません。「更新」を押してください。</div>';
      }
      return;
    }

    const seriesList = getActiveFertSeriesList_(data);
    if (_fertSelectedCode !== 'all' && !seriesList.some(function (s) { return s.itemCode === _fertSelectedCode; })) {
      _fertSelectedCode = 'all';
    }

    // 1) 次期見通しヒーローカード
    const outlookHtml = buildFertOutlookCardHtml_(data, conf);

    // 2) サブタブ（国内 vs 国際原料）
    const subTabsHtml = [
      '<div class="fert-subtabs">',
      '  <button type="button" class="fert-subtab-btn" data-subtab="domestic" style="border:1.5px solid ' + (_fertSubTab === 'domestic' ? conf.color : conf.border) + ';background:' + (_fertSubTab === 'domestic' ? conf.color : '#fff') + ';color:' + (_fertSubTab === 'domestic' ? '#fff' : '#334155') + ';">',
      '    <div class="fert-subtab-title">🇯🇵 国内肥料（農水省統計）</div>',
      '    <div class="fert-subtab-sub">20kg袋目安・物価指数（令和2年=100）</div>',
      '  </button>',
      '  <button type="button" class="fert-subtab-btn" data-subtab="intl" style="border:1.5px solid ' + (_fertSubTab === 'intl' ? conf.color : conf.border) + ';background:' + (_fertSubTab === 'intl' ? conf.color : '#fff') + ';color:' + (_fertSubTab === 'intl' ? '#fff' : '#334155') + ';">',
      '    <div class="fert-subtab-title">🌍 国際原料・為替（先行指標）</div>',
      '    <div class="fert-subtab-sub">国内価格へ3〜6ヶ月後に波及する原料市況</div>',
      '  </button>',
      '</div>'
    ].join('');

    // 3) グラフカード（単位・期間・品目チップ・SVG・月別詳細）
    const metricBtnsHtml = _fertSubTab === 'domestic'
      ? [
        '<div class="fert-seg-group">',
        '  <button type="button" class="fert-metric-btn fert-seg-btn" data-metric="retail" style="background:' + (_fertDomesticMetric === 'retail' ? conf.color : 'transparent') + ';color:' + (_fertDomesticMetric === 'retail' ? '#fff' : '#475569') + ';">💴 20kg参考価格</button>',
        '  <button type="button" class="fert-metric-btn fert-seg-btn" data-metric="index" style="background:' + (_fertDomesticMetric === 'index' ? conf.color : 'transparent') + ';color:' + (_fertDomesticMetric === 'index' ? '#fff' : '#475569') + ';">📊 指数(2020=100)</button>',
        '</div>'
      ].join('')
      : [
        '<div class="fert-seg-group">',
        '  <button type="button" class="fert-curr-btn fert-seg-btn" data-curr="jpy" style="background:' + (_fertIntlCurrency === 'jpy' ? conf.color : 'transparent') + ';color:' + (_fertIntlCurrency === 'jpy' ? '#fff' : '#475569') + ';">💴 円換算(円/t)</button>',
        '  <button type="button" class="fert-curr-btn fert-seg-btn" data-curr="usd" style="background:' + (_fertIntlCurrency === 'usd' ? conf.color : 'transparent') + ';color:' + (_fertIntlCurrency === 'usd' ? '#fff' : '#475569') + ';">💵 ドル建て($/t)</button>',
        '</div>'
      ].join('');

    const periodBtnsHtml = [
      { m: 12, label: '1年' },
      { m: 36, label: '3年' },
      { m: 0, label: '全期間' }
    ].map(function (p) {
      const on = _fertPeriodMonths === p.m;
      return '<button type="button" class="fert-period-btn fert-seg-btn" data-months="' + p.m + '" style="background:' + (on ? conf.color : 'transparent') + ';color:' + (on ? '#fff' : '#475569') + ';">' + p.label + '</button>';
    }).join('');

    const controlsRowHtml = [
      '<div class="fert-toolbar">',
      metricBtnsHtml,
      '  <div class="fert-seg-group">' + periodBtnsHtml + '</div>',
      '</div>'
    ].join('');

    const chipsHtml = [
      '<div class="fert-chips">',
      '  <button type="button" class="fert-chip-btn" data-code="all" style="border:1px solid ' + (_fertSelectedCode === 'all' ? conf.color : conf.border) + ';background:' + (_fertSelectedCode === 'all' ? conf.color : '#fff') + ';color:' + (_fertSelectedCode === 'all' ? '#fff' : '#334155') + ';">主要品目を比較</button>',
      seriesList.map(function (s) {
        const on = _fertSelectedCode === s.itemCode;
        return '<button type="button" class="fert-chip-btn" data-code="' + esc_(s.itemCode) + '" style="border:1px solid ' + (on ? s.color : conf.border) + ';background:' + (on ? s.color : '#fff') + ';color:' + (on ? '#fff' : '#334155') + ';"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:' + (on ? '#fff' : s.color) + ';margin-right:4px;"></span>' + esc_(s.shortName || s.itemName) + '</button>';
      }).join(''),
      '</div>'
    ].join('');

    let targetSeries = seriesList;
    if (_fertSelectedCode === 'all') {
      if (_fertSubTab === 'domestic') {
        const preferred = _fertDomesticMetric === 'retail'
          ? ['high_analysis_compound', 'ordinary_compound', 'urea', 'potassium_chloride', 'ammonium_sulfate']
          : ['fert_total', 'high_analysis_compound', 'ordinary_compound', 'urea', 'potassium_chloride'];
        targetSeries = seriesList.filter(function (s) { return preferred.indexOf(s.itemCode) >= 0; });
      }
      if (!targetSeries.length) targetSeries = seriesList.slice(0, 5);
    } else {
      targetSeries = seriesList.filter(function (s) { return s.itemCode === _fertSelectedCode; });
    }

    const chartBox = buildFertilizerChartHtml_(targetSeries, data.fxSeries || [], conf, controlsRowHtml + chipsHtml);

    // 4) 品目別 最新価格・動向リスト（スクロール閉じ込めなし・全行クリック可能）
    const sortedSeries = getSortedFertSeries_(seriesList);
    const useSparkJpy = _fertSubTab === 'intl' && _fertIntlCurrency === 'jpy';
    const rowsHtml = sortedSeries.map(function (s) {
      const pts = s.points || [];
      const last = pts[pts.length - 1];
      const val = fertPointDisplayVal_(last);
      const secondaryTxt = formatFertSecondaryVal_(s.itemCode, data);
      const badge = fertTrendBadgeInfo_(last && last.momPct, last && last.yoyPct);
      const isEst = _fertSubTab === 'domestic' && _fertDomesticMetric === 'retail' && last && last.meta && last.meta.estimatedRetail;
      const isFocused = _fertSelectedCode === s.itemCode;
      const sparkSvg = buildFertSparklineSvg_(pts, s.color, useSparkJpy);
      const focusTag = isFocused
        ? '<span style="font-size:9.5px;background:#2E7D32;color:#fff;border-radius:4px;padding:1px 5px;font-weight:800;">グラフ表示中</span>'
        : '';
      const specLine = [s.spec || '', (last && last.ym) ? ('(' + last.ym.replace('-', '/') + ')') : '', isEst ? '※指数換算' : '']
        .filter(Boolean).join(' ');

      return [
        '<button type="button" class="fert-item-row' + (isFocused ? ' is-selected' : '') + '" data-code="' + esc_(s.itemCode) + '" aria-pressed="' + (isFocused ? 'true' : 'false') + '">',
        '  <div class="fert-item-main">',
        '    <div class="fert-item-name">',
        '      <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' + esc_(s.color) + ';flex:0 0 9px;"></span>',
        '      <span>' + esc_(s.itemName) + '</span>',
        focusTag,
        '    </div>',
        (specLine ? '<div class="fert-item-spec">' + esc_(specLine) + '</div>' : ''),
        '  </div>',
        '  <div class="fert-item-spark" title="直近12ヶ月の推移">' + sparkSvg + '</div>',
        '  <div class="fert-item-val">',
        '    <div class="fert-item-val-main">' + esc_(fmtFertValue_(val)) + '</div>',
        (secondaryTxt ? '<div class="fert-item-val-sub">' + esc_(secondaryTxt) + '</div>' : ''),
        '  </div>',
        '  <div class="fert-pct-cell fert-item-mom" style="color:' + pctColor_(last && last.momPct) + ';"><span class="fert-pct-cap">前月比</span>' + esc_(fmtPctBadge_(last && last.momPct)) + '</div>',
        '  <div class="fert-pct-cell fert-item-yoy" style="color:' + pctColor_(last && last.yoyPct) + ';"><span class="fert-pct-cap">前年比</span>' + esc_(fmtPctBadge_(last && last.yoyPct)) + '</div>',
        '  <div class="fert-trend-cell"><span style="display:inline-block;padding:3px 7px;border-radius:999px;font-size:10px;font-weight:800;color:' + badge.color + ';background:' + badge.bg + ';">' + esc_(badge.text) + '</span></div>',
        '</button>'
      ].join('');
    }).join('');

    const sortBtnsHtml = [
      { key: 'default', label: '標準順' },
      { key: 'yoy_desc', label: '前年比 ▲高い順' },
      { key: 'yoy_asc', label: '前年比 ▼安い順' }
    ].map(function (sb) {
      const on = _fertSortMode === sb.key;
      return '<button type="button" class="fert-sort-btn fert-seg-btn" data-sort="' + sb.key + '" style="background:' + (on ? conf.color : 'transparent') + ';color:' + (on ? '#fff' : '#475569') + ';">' + sb.label + '</button>';
    }).join('');

    const listHint = (_fertSubTab === 'domestic' && _fertDomesticMetric === 'retail')
      ? '<div style="font-size:10px;color:#64748b;margin-top:8px;">※「指数換算」は令和2年全国平均小売価格（農水省）に月次価格指数を掛けた参考価格（20kg袋目安）です。</div>'
      : '';

    const listCardHtml = [
      '<div class="fert-card">',
      '  <div class="fert-list-head">',
      '    <div>',
      '      <span style="font-size:13px;font-weight:900;color:#0f172a;">📋 品目別 最新価格・動向</span>',
      '      <span style="font-size:10.5px;color:#64748b;margin-left:6px;">行をタップするとグラフを拡大表示</span>',
      '    </div>',
      '    <div class="fert-seg-group">' + sortBtnsHtml + '</div>',
      '  </div>',
      '  <div class="fert-col-headers">',
      '    <span>品目・規格</span><span>1年推移</span><span style="text-align:right;">最新値</span><span style="text-align:right;">前月比</span><span style="text-align:right;">前年比</span><span style="text-align:right;">動向</span>',
      '  </div>',
      '  <div class="fert-item-list">' + rowsHtml + '</div>',
      listHint,
      '</div>'
    ].join('');

    // 5) JA全農発表カード & ソース鮮度フッター
    const noticesCardHtml = buildFertNoticesCardHtml_(data);
    const live = data.liveSources || {};
    const srcBadge = function (label, ok) {
      return '<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;background:' + (ok ? '#E8F5E9' : '#f1f5f9') + ';color:' + (ok ? '#2E7D32' : '#64748b') + ';border:1px solid ' + (ok ? '#C8E6C9' : '#e2e8f0') + ';">' + (ok ? '● ' : '○ ') + label + '</span>';
    };
    const sourcesFooterHtml = [
      '<div class="fert-sources-bar">',
      '  <span>データ取得状況:</span>',
      srcBadge('農水省統計', !!live.maff),
      srcBadge('World Bank', !!live.worldBank),
      srcBadge('為替USD/JPY', !!live.fx),
      srcBadge('JA全農', !!live.zennoh),
      '</div>'
    ].join('');

    wrap.innerHTML = outlookHtml + subTabsHtml + chartBox.html + listCardHtml + noticesCardHtml + sourcesFooterHtml;
    bindFertilizerControls_(wrap, chartBox.months, targetSeries, chartBox.fxByYm, chartBox.coordsByIdx, conf);
  }

  function buildFertilizerChartHtml_(targetSeries, fxSeries, conf, headerControlsHtml) {
    const ymSet = new Set();
    const slicedByCode = {};
    targetSeries.forEach(function (s) {
      const sliced = slicePointsByPeriod_(s.points, _fertPeriodMonths);
      slicedByCode[s.itemCode] = {};
      sliced.forEach(function (pt) {
        ymSet.add(pt.ym);
        slicedByCode[s.itemCode][pt.ym] = pt;
      });
    });
    const months = Array.from(ymSet).sort();
    const fxByYm = {};
    (fxSeries || []).forEach(function (pt) { fxByYm[pt.ym] = pt.value; });

    if (!months.length) {
      return {
        months: [],
        fxByYm: fxByYm,
        coordsByIdx: {},
        html: [
          '<div id="fertChartCard" class="fert-card">',
          (headerControlsHtml || ''),
          '  <div style="padding:24px;text-align:center;color:#90A4AE;font-size:12px;">グラフデータがありません</div>',
          '</div>'
        ].join('')
      };
    }

    const n = months.length;
    if (_fertHoverIdx < 0 || _fertHoverIdx >= n) {
      _fertHoverIdx = n - 1;
    }

    const W = 680;
    const H = 275;
    const padL = 64;
    const padR = 18;
    const padT = 26;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const allVals = [];
    const singleStatPts = [];
    targetSeries.forEach(function (s) {
      months.forEach(function (ym) {
        const v = fertPointDisplayVal_(slicedByCode[s.itemCode][ym]);
        if (v != null) {
          allVals.push(v);
          if (targetSeries.length === 1) singleStatPts.push({ ym: ym, val: v });
        }
      });
    });

    let vMinRaw = allVals.length ? Math.min.apply(null, allVals) : 0;
    let vMaxRaw = allVals.length ? Math.max.apply(null, allVals) : 100;
    if (vMinRaw === vMaxRaw) {
      vMinRaw = Math.max(0, vMinRaw * 0.85);
      vMaxRaw = vMaxRaw > 0 ? vMaxRaw * 1.15 : 100;
    }
    const span = vMaxRaw - vMinRaw;
    const step = niceStep_(span * 1.15, 4);
    const yMin = Math.max(0, Math.floor((vMinRaw - span * 0.08) / step) * step);
    const yMax = Math.max(yMin + step, Math.ceil((vMaxRaw + span * 0.08) / step) * step);

    function xFor(idx) {
      if (n <= 1) return padL + plotW / 2;
      return padL + (idx / (n - 1)) * plotW;
    }

    function yFor(v) {
      return padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
    }

    // 単一品目選択時の期間サマリーバー
    let periodStatsHtml = '';
    if (targetSeries.length === 1 && singleStatPts.length) {
      let minPt = singleStatPts[0];
      let maxPt = singleStatPts[0];
      singleStatPts.forEach(function (p) {
        if (p.val < minPt.val) minPt = p;
        if (p.val > maxPt.val) maxPt = p;
      });
      const firstPt = singleStatPts[0];
      const lastPt = singleStatPts[singleStatPts.length - 1];
      const chgPct = firstPt.val > 0 ? (((lastPt.val - firstPt.val) / firstPt.val) * 100) : null;
      periodStatsHtml = [
        '<div class="fert-period-stats">',
        '  <div class="fert-pstat"><div class="fert-pstat-k">最新値</div><div class="fert-pstat-v">' + esc_(fmtFertValue_(lastPt.val)) + '</div><div class="fert-pstat-s">' + esc_(lastPt.ym.replace('-', '/')) + '</div></div>',
        '  <div class="fert-pstat"><div class="fert-pstat-k">期間最安</div><div class="fert-pstat-v" style="color:#1565C0;">' + esc_(fmtFertValue_(minPt.val)) + '</div><div class="fert-pstat-s">' + esc_(minPt.ym.replace('-', '/')) + '</div></div>',
        '  <div class="fert-pstat"><div class="fert-pstat-k">期間最高</div><div class="fert-pstat-v" style="color:#C62828;">' + esc_(fmtFertValue_(maxPt.val)) + '</div><div class="fert-pstat-s">' + esc_(maxPt.ym.replace('-', '/')) + '</div></div>',
        '  <div class="fert-pstat"><div class="fert-pstat-k">期間変化</div><div class="fert-pstat-v" style="color:' + pctColor_(chgPct) + ';">' + esc_(fmtPctBadge_(chgPct)) + '</div><div class="fert-pstat-s">' + esc_(firstPt.ym.replace('-', '/')) + '比</div></div>',
        '</div>'
      ].join('');
    }

    const parts = [];
    parts.push('<div id="fertChartCard" class="fert-card">');
    if (headerControlsHtml) parts.push(headerControlsHtml);
    if (periodStatsHtml) parts.push(periodStatsHtml);
    parts.push('<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:6px;font-size:10.5px;color:#64748b;">');
    parts.push('  <div style="display:inline-flex;flex-wrap:wrap;gap:10px;">' + targetSeries.map(function (s) {
      return '<span style="display:inline-flex;align-items:center;gap:4px;font-weight:700;color:#334155;"><span style="display:inline-block;width:12px;border-top:2.5px solid ' + esc_(s.color) + ';"></span><span>' + esc_(s.shortName || s.itemName) + '</span></span>';
    }).join('') + '</div>');
    parts.push('  <span>単位: ' + esc_(fertUnitLabel_()) + '</span>');
    parts.push('</div>');

    parts.push('<svg id="fertTrendSvg" viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;touch-action:pan-y;user-select:none;">');

    const isSingle = targetSeries.length === 1;
    if (isSingle) {
      const gradColor = targetSeries[0].color || conf.color;
      parts.push('<defs><linearGradient id="fertAreaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + esc_(gradColor) + '" stop-opacity="0.22"/><stop offset="100%" stop-color="' + esc_(gradColor) + '" stop-opacity="0.02"/></linearGradient></defs>');
    }

    // Y軸グリッド
    let guard = 0;
    for (let v = yMin; v <= yMax + step * 0.001; v += step) {
      if (++guard > 20) break;
      const yy = yFor(v);
      parts.push('<line x1="' + padL + '" y1="' + yy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yy.toFixed(1) + '" stroke="#e2e8f0" stroke-width="1" />');
      parts.push('<text x="' + (padL - 7) + '" y="' + (yy + 3.5).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="#64748b">' + esc_(fmtFertAxisVal_(v)) + '</text>');
    }

    // 国内指数100基準線 または 単一品目平均線
    if (_fertSubTab === 'domestic' && _fertDomesticMetric === 'index' && 100 >= yMin && 100 <= yMax) {
      const y100 = yFor(100);
      parts.push('<line x1="' + padL + '" y1="' + y100.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y100.toFixed(1) + '" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4 3" />');
      parts.push('<text x="' + (W - padR - 2) + '" y="' + (y100 - 4).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="#64748b">2020年基準(100)</text>');
    } else if (isSingle && allVals.length >= 2) {
      const avgVal = allVals.reduce(function (acc, v) { return acc + v; }, 0) / allVals.length;
      if (avgVal >= yMin && avgVal <= yMax) {
        const yAvg = yFor(avgVal);
        parts.push('<line x1="' + padL + '" y1="' + yAvg.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yAvg.toFixed(1) + '" stroke="#94a3b8" stroke-width="1.1" stroke-dasharray="4 3" />');
        parts.push('<text x="' + (W - padR - 2) + '" y="' + (yAvg - 4).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="#64748b">期間平均 ' + esc_(fmtFertValue_(avgVal)) + '</text>');
      }
    }

    // 春肥(11月)・秋肥(6月)改定月縦ガイド線
    months.forEach(function (ym, idx) {
      const mm = ym.slice(5, 7);
      if (mm !== '06' && mm !== '11') return;
      const xx = xFor(idx);
      const isAutumn = mm === '06';
      const stroke = isAutumn ? '#FFCC80' : '#A5D6A7';
      const bgPill = isAutumn ? '#FFF3E0' : '#E8F5E9';
      const txtCol = isAutumn ? '#E65100' : '#2E7D32';
      parts.push('<line x1="' + xx.toFixed(1) + '" y1="' + padT + '" x2="' + xx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="' + stroke + '" stroke-width="1.2" stroke-dasharray="3 3" />');
      parts.push('<rect x="' + (xx - 8).toFixed(1) + '" y="' + (padT - 17).toFixed(1) + '" width="16" height="14" rx="4" fill="' + bgPill + '" stroke="' + stroke + '" stroke-width="0.8" />');
      parts.push('<text x="' + xx.toFixed(1) + '" y="' + (padT - 6.5).toFixed(1) + '" text-anchor="middle" font-size="9.5" font-weight="800" fill="' + txtCol + '">' + (isAutumn ? '秋' : '春') + '</text>');
    });

    // 折れ線 & エリア描画 + ホバー用座標マップ収集
    const coordsByIdx = {};
    targetSeries.forEach(function (s) {
      const ptsStr = [];
      const areaPts = [];
      const dotCoords = [];
      let firstX = null;
      let lastX = null;
      months.forEach(function (ym, i) {
        const v = fertPointDisplayVal_(slicedByCode[s.itemCode][ym]);
        if (v == null) return;
        const xx = xFor(i).toFixed(1);
        const yy = yFor(v).toFixed(1);
        if (firstX == null) firstX = xx;
        lastX = xx;
        ptsStr.push(xx + ',' + yy);
        areaPts.push(xx + ',' + yy);
        dotCoords.push({ x: xx, y: yy });
        if (!coordsByIdx[i]) coordsByIdx[i] = {};
        coordsByIdx[i][s.itemCode] = { x: xx, y: yy };
      });
      if (isSingle && areaPts.length >= 2 && firstX != null && lastX != null) {
        const baseBottom = (padT + plotH).toFixed(1);
        const areaPoly = firstX + ',' + baseBottom + ' ' + areaPts.join(' ') + ' ' + lastX + ',' + baseBottom;
        parts.push('<polygon fill="url(#fertAreaGrad)" points="' + areaPoly + '" />');
      }
      if (ptsStr.length >= 2) {
        parts.push('<polyline fill="none" stroke="' + esc_(s.color) + '" stroke-width="' + (isSingle ? '2.8' : '2.2') + '" stroke-linejoin="round" stroke-linecap="round" points="' + ptsStr.join(' ') + '" />');
      }
      if (isSingle && n <= 36) {
        dotCoords.forEach(function (dc) {
          parts.push('<circle cx="' + dc.x + '" cy="' + dc.y + '" r="2.6" fill="' + esc_(s.color) + '" stroke="#fff" stroke-width="1" />');
        });
      }
    });

    // X軸ラベル
    const labelStep = Math.max(1, Math.ceil(n / 7));
    months.forEach(function (ym, i) {
      const isLast = i === n - 1;
      if (i % labelStep !== 0 && !(isLast && (n - 1) % labelStep >= Math.ceil(labelStep / 2))) return;
      const cx = xFor(i);
      const anchor = i === 0 && n > 1 ? 'start' : (isLast && n > 1 ? 'end' : 'middle');
      parts.push('<text x="' + cx.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="' + anchor + '" font-size="10.5" fill="#64748b">' + esc_(ym.replace('-', '/')) + '</text>');
    });

    // クロスヘア + 選択月ドットマーカー
    const selX = xFor(_fertHoverIdx).toFixed(1);
    parts.push('<line id="fertChartCrosshair" x1="' + selX + '" y1="' + padT + '" x2="' + selX + '" y2="' + (padT + plotH) + '" stroke="' + conf.color + '" stroke-width="1.5" stroke-dasharray="3 3" opacity="0.8" />');
    targetSeries.forEach(function (s) {
      const pt = coordsByIdx[_fertHoverIdx] && coordsByIdx[_fertHoverIdx][s.itemCode];
      parts.push('<circle class="fert-hover-dot" data-code="' + esc_(s.itemCode) + '" cx="' + (pt ? pt.x : selX) + '" cy="' + (pt ? pt.y : padT) + '" r="4.5" fill="' + esc_(s.color) + '" stroke="#fff" stroke-width="2" visibility="' + (pt ? 'visible' : 'hidden') + '" />');
    });

    // ホバー/タップ判定領域
    const slotW = n > 1 ? plotW / (n - 1) : plotW;
    months.forEach(function (ym, i) {
      const cx = xFor(i);
      const xL = n === 1 ? padL : Math.max(padL, cx - slotW / 2);
      const xR = n === 1 ? (padL + plotW) : Math.min(padL + plotW, cx + slotW / 2);
      parts.push('<rect class="fert-chart-hit" data-idx="' + i + '" data-cx="' + cx.toFixed(1) + '" x="' + xL.toFixed(1) + '" y="' + padT + '" width="' + Math.max(1, xR - xL).toFixed(1) + '" height="' + plotH + '" fill="transparent" style="cursor:pointer;" />');
    });

    parts.push('</svg>');
    parts.push('<div id="fertChartHoverDetail" class="fert-hover-detail" style="background:' + conf.bg + ';border:1px solid ' + conf.border + ';">' + formatFertHoverDetailHtml_(months[_fertHoverIdx], targetSeries, fxByYm) + '</div>');
    parts.push('<div style="font-size:10px;color:#64748b;margin-top:6px;">※縦線「春(11月)」「秋(6月)」はJA全農の肥期改定月です。グラフ上をタップ・なぞると月別詳細を確認できます。</div>');
    parts.push('</div>');

    return { months: months, fxByYm: fxByYm, coordsByIdx: coordsByIdx, html: parts.join('') };
  }

  function formatFertHoverDetailHtml_(ym, targetSeries, fxByYm) {
    if (!ym) return '';
    const ymLabel = ym.replace('-', '年') + '月';
    const mm = ym.slice(5, 7);
    const seasonBadge = mm === '11'
      ? '<span style="background:#E8F5E9;color:#2E7D32;border:1px solid #A5D6A7;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:800;">春肥改定月</span>'
      : (mm === '06'
        ? '<span style="background:#FFF3E0;color:#E65100;border:1px solid #FFCC80;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:800;">秋肥改定月</span>'
        : '');
    const fx = fxByYm[ym];
    const fxTag = fx != null
      ? ('<span style="background:#fff;color:#475569;border:1px solid #cbd5e1;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700;">為替 ' + Number(fx).toFixed(1) + '円/$</span>')
      : '';
    const cardsHtml = targetSeries.map(function (s) {
      const pt = (s.points || []).filter(function (p) { return p.ym === ym; })[0];
      const val = fertPointDisplayVal_(pt);
      const momTxt = pt && pt.momPct != null ? fmtPctBadge_(pt.momPct) : '—';
      const yoyTxt = pt && pt.yoyPct != null ? fmtPctBadge_(pt.yoyPct) : '—';
      return [
        '<div class="fert-hover-item">',
        '  <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;">',
        '    <span style="display:inline-flex;align-items:center;gap:4px;font-weight:800;color:#334155;"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:' + esc_(s.color) + ';"></span>' + esc_(s.shortName || s.itemName) + '</span>',
        '    <span style="font-size:12.5px;font-weight:900;color:#0f172a;">' + esc_(fmtFertValue_(val)) + '</span>',
        '  </div>',
        '  <div style="font-size:10px;color:#64748b;margin-top:2px;">',
        '    前月比 <strong style="color:' + pctColor_(pt && pt.momPct) + ';">' + esc_(momTxt) + '</strong>',
        '    <span style="margin:0 4px;">/</span>',
        '    前年比 <strong style="color:' + pctColor_(pt && pt.yoyPct) + ';">' + esc_(yoyTxt) + '</strong>',
        '  </div>',
        '</div>'
      ].join('');
    }).join('');
    return [
      '<div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;">',
      '  <strong style="font-size:12px;color:#0f172a;">📅 ' + esc_(ymLabel) + '</strong>',
      seasonBadge,
      fxTag,
      '</div>',
      '<div class="fert-hover-grid">' + cardsHtml + '</div>'
    ].join('');
  }

  function bindFertilizerControls_(wrap, months, targetSeries, fxByYm, coordsByIdx, conf) {
    wrap.querySelectorAll('.fert-subtab-btn').forEach(function (btn) {
      btn.onclick = function () {
        _fertSubTab = btn.getAttribute('data-subtab') === 'intl' ? 'intl' : 'domestic';
        _fertSelectedCode = 'all';
        _fertHoverIdx = -1;
        renderFertilizerPanel_();
      };
    });
    wrap.querySelectorAll('.fert-metric-btn').forEach(function (btn) {
      btn.onclick = function () {
        _fertDomesticMetric = btn.getAttribute('data-metric') === 'index' ? 'index' : 'retail';
        _fertHoverIdx = -1;
        renderFertilizerPanel_();
      };
    });
    wrap.querySelectorAll('.fert-curr-btn').forEach(function (btn) {
      btn.onclick = function () {
        _fertIntlCurrency = btn.getAttribute('data-curr') === 'usd' ? 'usd' : 'jpy';
        _fertHoverIdx = -1;
        renderFertilizerPanel_();
      };
    });
    wrap.querySelectorAll('.fert-period-btn').forEach(function (btn) {
      btn.onclick = function () {
        _fertPeriodMonths = Number(btn.getAttribute('data-months')) || 0;
        _fertHoverIdx = -1;
        renderFertilizerPanel_();
      };
    });
    wrap.querySelectorAll('.fert-chip-btn').forEach(function (btn) {
      btn.onclick = function () {
        _fertSelectedCode = btn.getAttribute('data-code') || 'all';
        renderFertilizerPanel_();
      };
    });
    wrap.querySelectorAll('.fert-sort-btn').forEach(function (btn) {
      btn.onclick = function () {
        const mode = btn.getAttribute('data-sort') || 'default';
        _fertSortMode = (mode === 'yoy_desc' || mode === 'yoy_asc') ? mode : 'default';
        renderFertilizerPanel_();
      };
    });
    wrap.querySelectorAll('.fert-item-row').forEach(function (row) {
      row.onclick = function () {
        const code = row.getAttribute('data-code') || 'all';
        _fertSelectedCode = (_fertSelectedCode === code) ? 'all' : code;
        renderFertilizerPanel_();
        const card = document.getElementById('fertChartCard');
        if (card && typeof card.scrollIntoView === 'function') {
          card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      };
    });

    const cross = wrap.querySelector('#fertChartCrosshair');
    const detail = wrap.querySelector('#fertChartHoverDetail');
    const hoverDots = wrap.querySelectorAll('.fert-hover-dot');
    function selectMonthIdx(idx, cx) {
      if (idx < 0 || idx >= months.length) return;
      _fertHoverIdx = idx;
      if (cross && cx) {
        cross.setAttribute('x1', cx);
        cross.setAttribute('x2', cx);
      }
      const coordMap = (coordsByIdx && coordsByIdx[idx]) || {};
      hoverDots.forEach(function (dot) {
        const code = dot.getAttribute('data-code');
        const pt = coordMap[code];
        if (pt) {
          dot.setAttribute('cx', pt.x);
          dot.setAttribute('cy', pt.y);
          dot.setAttribute('visibility', 'visible');
        } else {
          dot.setAttribute('visibility', 'hidden');
        }
      });
      if (detail) {
        detail.innerHTML = formatFertHoverDetailHtml_(months[idx], targetSeries, fxByYm);
      }
    }

    let pointerScrubbing = false;
    const svgEl = wrap.querySelector('#fertTrendSvg');
    if (svgEl) {
      svgEl.addEventListener('pointerdown', function () { pointerScrubbing = true; });
      svgEl.addEventListener('pointerup', function () { pointerScrubbing = false; });
      svgEl.addEventListener('pointercancel', function () { pointerScrubbing = false; });
      svgEl.addEventListener('pointerleave', function () { pointerScrubbing = false; });
    }
    wrap.querySelectorAll('.fert-chart-hit').forEach(function (hit) {
      const idx = Number(hit.getAttribute('data-idx'));
      const cx = hit.getAttribute('data-cx');
      hit.addEventListener('mouseenter', function () { selectMonthIdx(idx, cx); });
      hit.addEventListener('pointermove', function (ev) {
        if (pointerScrubbing || ev.pointerType === 'mouse') {
          selectMonthIdx(idx, cx);
        }
      });
      hit.addEventListener('click', function () { selectMonthIdx(idx, cx); });
    });
  }

  // ==========================================
  // Phase 3〜4: 6ヶ月価格予測・種まき逆算レコメンド
  // ==========================================
  const _originFetchTried = new Set();

  function addDaysLocalYmd_(ymd, deltaDays) {
    const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    const dt = m
      ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (Number(deltaDays) || 0)))
      : new Date(Date.now() + (Number(deltaDays) || 0) * 86400000);
    const y = dt.getUTCFullYear();
    const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return y + '-' + mo + '-' + d;
  }

  function nextSpringMarchYmd_(todayStr) {
    const m = String(todayStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    const yr = m ? Number(m[1]) : new Date().getFullYear();
    const mo = m ? Number(m[2]) : (new Date().getMonth() + 1);
    const targetYear = mo >= 3 ? yr + 1 : yr;
    return targetYear + '-03-01';
  }

  function buildFallbackForecastCtx_(region) {
    const reg = resolveDataRegion_(region || 'tokyo');
    const conf = MARKETS[reg] || {};
    const d = _cache[dailyCacheKey_(reg, '')] || _cache[dailyCacheKey_(reg, _selectedDate)];
    const items = (d && Array.isArray(d.items)) ? d.items : [];
    const dateLabel = d ? fmtDateLabel_(d.date) : '—';
    const latestDate = dateLabel && dateLabel !== '—' ? dateLabel : '';
    const map = {};
    items.forEach(function (it) {
      if (!it || !it.name) return;
      const unitSize = (it.unitSize != null && isFinite(Number(it.unitSize)) && Number(it.unitSize) > 0)
        ? Number(it.unitSize)
        : 1;
      const mid = (it.mid != null && isFinite(Number(it.mid))) ? Number(it.mid) : null;
      const midPerKg = (mid != null && mid > 0)
        ? (unitSize > 0 ? Math.round((mid / unitSize) * 10) / 10 : mid)
        : null;
      map[it.name] = {
        name: it.name,
        latest: {
          date: latestDate,
          mid: mid,
          midPerKg: midPerKg,
          unitSize: unitSize,
          unit: it.unit || 'kg',
          origin: it.origin || ''
        },
        recent14AvgPerKg: midPerKg,
        prev14AvgPerKg: null,
        momentumPct: 0,
        monthlyActuals: {},
        topOrigins: it.origin ? [{ origin: it.origin, count: 1 }] : [],
        recentSeries: []
      };
    });
    return {
      region: reg,
      market: (conf && conf.tabLabel) || reg,
      today: todayYmd_(),
      latestDate: latestDate,
      itemStats: map,
      orgCost10aByCrop: {},
      croptypes: []
    };
  }

  async function ensureForecastContextLoaded_(region, force) {
    const reg = resolveDataRegion_(region || 'tokyo');
    const amf = window.AgriMarketForecast;
    if (!amf || typeof amf.loadContext !== 'function') {
      return _forecastCtxCache[reg] || buildFallbackForecastCtx_(reg);
    }
    if (!force && _forecastCtxCache[reg]) {
      return _forecastCtxCache[reg];
    }
    if (_forecastCtxLoading[reg]) {
      return _forecastCtxCache[reg] || buildFallbackForecastCtx_(reg);
    }
    _forecastCtxLoading[reg] = true;
    try {
      const ctx = await amf.loadContext(reg, !!force);
      if (ctx) _forecastCtxCache[reg] = ctx;
    } catch (e) {
      console.warn('forecast loadContext failed', e);
    } finally {
      _forecastCtxLoading[reg] = false;
    }
    if (_active === 'recommend') {
      renderMarketMeta_();
      renderRecommendPanel_();
    } else if (resolveDataRegion_(_active) === reg && _viewMode === 'chart' && _chartTab === 'forecast') {
      renderMarketMeta_();
      const chartWrap = document.getElementById('marketChartPanel');
      if (chartWrap) renderForecastChart_(chartWrap);
    }
    return _forecastCtxCache[reg] || buildFallbackForecastCtx_(reg);
  }

  function renderForecastChart_(wrap) {
    if (!wrap) return;
    const conf = MARKETS[_active];
    const data = getDailyData_(_active, _selectedDate);
    const amf = window.AgriMarketForecast;
    if (!amf || typeof amf.forecastCropMarketSeries !== 'function') {
      wrap.innerHTML = '<div style="padding:20px;text-align:center;color:#90A4AE;font-size:12px;">価格・市況予測モジュールを読み込み中です。</div>';
      return;
    }

    const reg = resolveDataRegion_(_active);
    if (!_forecastCtxCache[reg] && !_forecastCtxLoading[reg]) {
      ensureForecastContextLoaded_(reg, false);
    }
    const ctx = _forecastCtxCache[reg] || buildFallbackForecastCtx_(reg);

    const dataNames = uniqueItemNames_(data && data.items);
    const modelNames = Object.keys(amf.MODELS || {});
    const optionSet = new Set();
    dataNames.forEach(function (n) { if (n) optionSet.add(n); });
    modelNames.forEach(function (n) { if (n) optionSet.add(n); });
    const optionNames = Array.from(optionSet);

    let targetItem = resolveHistoryTargetItem_(data) || '';
    if (!targetItem && optionNames.length) targetItem = optionNames[0];
    if (!targetItem) targetItem = 'キャベツ';
    if (optionSet.size && !optionSet.has(targetItem)) {
      optionNames.unshift(targetItem);
    }

    const hit = typeof amf.findMarketItemStat === 'function'
      ? amf.findMarketItemStat(targetItem, ctx.itemStats)
      : null;
    const cropKey = typeof amf.resolveCropKey === 'function'
      ? amf.resolveCropKey(targetItem)
      : targetItem;
    const model = (amf.MODELS && amf.MODELS[cropKey]) || null;
    const origins = typeof amf.resolveOriginsForCrop === 'function'
      ? amf.resolveOriginsForCrop(model || { mainOrigins: {} }, hit ? hit.stat : null, todayYmd_())
      : [];
    const impactsMap = typeof amf.getCachedOriginImpactsMap === 'function'
      ? amf.getCachedOriginImpactsMap()
      : {};
    const primaryOrigin = origins[0] || '';
    if (primaryOrigin && !impactsMap[primaryOrigin] && !_originFetchTried.has(primaryOrigin) && typeof amf.fetchOriginWeatherImpact === 'function') {
      _originFetchTried.add(primaryOrigin);
      amf.fetchOriginWeatherImpact(primaryOrigin).then(function () {
        if (resolveDataRegion_(_active) === reg && _viewMode === 'chart' && _chartTab === 'forecast') {
          renderForecastChart_(wrap);
        }
      }).catch(function () {});
    }

    const fc = amf.forecastCropMarketSeries({
      cropName: targetItem,
      startDate: todayYmd_(),
      horizonTenDays: 18,
      marketCtx: ctx,
      originImpact: primaryOrigin ? impactsMap[primaryOrigin] : null
    });

    const scale = _perKgMode ? 1 : (fc.unitSize || 1);
    const unitSuffix = _perKgMode ? '円/kg' : ('円/' + fmtNum_(fc.unitSize || 1) + 'kg');
    const fmtFcVal = function (perKgVal) {
      if (perKgVal == null || !isFinite(Number(perKgVal))) return '—';
      const v = Math.round(Number(perKgVal) * scale);
      return v.toLocaleString('ja-JP') + unitSuffix;
    };

    const actualDisp = fc.latestActualPerKg != null
      ? fmtFcVal(fc.latestActualPerKg)
      : fmtFcVal(fc.effectiveBasePerKg);
    const actualSub = fc.latestActualPerKg != null
      ? ((fc.latestDate || '直近') + '実績 / 勢い ' + (fc.momentumPct >= 0 ? '+' : '') + fc.momentumPct + '%')
      : '季節基準モデル値';
    const m1Disp = fmtFcVal(fc.month1PredPerKg);
    const m3Disp = fmtFcVal(fc.month3PredPerKg);
    const peakDisp = fc.peakPoint ? fmtFcVal(fc.peakPoint.predMidPerKg) : '—';
    const peakSub = fc.peakPoint
      ? (fc.peakPoint.label + (fc.nextOffSeasonLabel ? ' / 端境:' + fc.nextOffSeasonLabel : ''))
      : '—';

    const selectOpts = optionNames.map(function (n) {
      const sel = n === targetItem ? ' selected' : '';
      return '<option value="' + esc_(n) + '"' + sel + '>' + esc_(n) + '</option>';
    }).join('');

    const svgHtml = typeof amf.renderForecastSvg === 'function'
      ? amf.renderForecastSvg(fc, { perKg: _perKgMode, accentColor: conf ? conf.color : '#00695C' })
      : '';

    const driverHtml = (fc.drivers || []).map(function (d) {
      return '<li style="margin:2px 0;">' + esc_(d) + '</li>';
    }).join('');

    wrap.innerHTML = [
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">',
      '  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">',
      '    <label for="marketForecastItemSelect" style="font-size:12px;font-weight:700;color:#37474F;">品目:</label>',
      '    <select id="marketForecastItemSelect" style="padding:5px 8px;border:1px solid ' + (conf ? conf.border : '#cfd8dc') + ';border-radius:6px;font-size:12.5px;font-weight:700;background:#fff;color:#263238;">' + selectOpts + '</select>',
      '    <label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:#455A64;cursor:pointer;">',
      '      <input type="checkbox" id="marketFcPerKg"' + (_perKgMode ? ' checked' : '') + ' /> 1kgあたり換算',
      '    </label>',
      '  </div>',
      '  <button type="button" id="marketFcGoRecommend" style="border:1px solid #80CBC4;background:#E0F2F1;color:#00695C;border-radius:6px;padding:5px 10px;font-size:11.5px;font-weight:800;cursor:pointer;">🌾 売れる野菜逆算へ</button>',
      '</div>',
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:10px;">',
      '  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;">',
      '    <div style="font-size:10.5px;color:#64748B;font-weight:700;">直近実勢（基準）</div>',
      '    <div style="font-size:14.5px;font-weight:800;color:#1E293B;margin-top:2px;">' + esc_(actualDisp) + '</div>',
      '    <div style="font-size:10px;color:#64748B;margin-top:2px;">' + esc_(actualSub) + '</div>',
      '  </div>',
      '  <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;padding:8px 10px;">',
      '    <div style="font-size:10.5px;color:#0369A1;font-weight:700;">1ヶ月後予測</div>',
      '    <div style="font-size:14.5px;font-weight:800;color:#0C4A6E;margin-top:2px;">' + esc_(m1Disp) + '</div>',
      '    <div style="font-size:10px;color:#0284C7;margin-top:2px;">旬別需給 × 勢い</div>',
      '  </div>',
      '  <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:8px 10px;">',
      '    <div style="font-size:10.5px;color:#15803D;font-weight:700;">3ヶ月後予測</div>',
      '    <div style="font-size:14.5px;font-weight:800;color:#14532D;margin-top:2px;">' + esc_(m3Disp) + '</div>',
      '    <div style="font-size:10px;color:#16A34A;margin-top:2px;">季節指数・現地統計</div>',
      '  </div>',
      '  <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:8px 10px;">',
      '    <div style="font-size:10.5px;color:#C2410C;font-weight:700;">高値ピーク・端境期</div>',
      '    <div style="font-size:14.5px;font-weight:800;color:#7C2D12;margin-top:2px;">' + esc_(peakDisp) + '</div>',
      '    <div style="font-size:10px;color:#EA580C;margin-top:2px;">' + esc_(peakSub) + '</div>',
      '  </div>',
      '</div>',
      '<div style="overflow-x:auto;border:1px solid #eceff1;border-radius:8px;padding:6px;background:#fff;margin-bottom:8px;">' + svgHtml + '</div>',
      '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;font-size:11px;color:#475569;line-height:1.5;">',
      '  <div style="font-weight:800;color:#334155;margin-bottom:3px;">🔮 予測根拠・主産地気象モデル' + (_forecastCtxLoading[reg] ? '（詳細統計読込中…）' : '') + '</div>',
      '  <ul style="margin:0;padding-left:18px;">' + driverHtml + '</ul>',
      '</div>'
    ].join('');

    const selEl = wrap.querySelector('#marketForecastItemSelect');
    if (selEl) {
      selEl.onchange = function () {
        _historyItem[reg] = selEl.value;
        _historySelectedIdx = -1;
        renderForecastChart_(wrap);
      };
    }
    const perKgEl = wrap.querySelector('#marketFcPerKg');
    if (perKgEl) {
      perKgEl.onchange = function () {
        _perKgMode = !!perKgEl.checked;
        renderForecastChart_(wrap);
      };
    }
    const recBtn = wrap.querySelector('#marketFcGoRecommend');
    if (recBtn) {
      recBtn.onclick = function () {
        _recState.region = reg;
        setActiveMarket_('recommend');
      };
    }
  }

  function renderRecommendPanel_() {
    const wrap = document.getElementById('marketRecommendPanel');
    if (!wrap) return;
    const amf = window.AgriMarketForecast;
    if (!amf || typeof amf.rankSowingCropsByMarket !== 'function') {
      wrap.innerHTML = '<div style="background:#fff;border:1px solid #cfd8dc;border-radius:8px;padding:20px;text-align:center;color:#78909C;font-size:12px;">売れる野菜逆算モデルを読み込み中です。</div>';
      return;
    }

    const today = todayYmd_();
    if (!_recState.sowingDate) _recState.sowingDate = today;
    const enabledRegions = [];
    (_displaySettings.enabledMarkets || ['tokyo', 'osaka']).forEach(function (k) {
      const dr = resolveDataRegion_(k);
      if (enabledRegions.indexOf(dr) < 0) enabledRegions.push(dr);
    });
    if (!enabledRegions.length) enabledRegions.push('tokyo', 'osaka');
    if (enabledRegions.indexOf(_recState.region) < 0) {
      _recState.region = enabledRegions[0];
    }
    const reg = _recState.region || 'tokyo';
    if (!_forecastCtxCache[reg] && !_forecastCtxLoading[reg]) {
      ensureForecastContextLoaded_(reg, false);
    }
    const ctx = _forecastCtxCache[reg] || buildFallbackForecastCtx_(reg);
    const impactsMap = typeof amf.getCachedOriginImpactsMap === 'function'
      ? amf.getCachedOriginImpactsMap()
      : {};

    const ranked = amf.rankSowingCropsByMarket({
      sowingDate: _recState.sowingDate,
      fieldCondition: _recState.cover,
      areaA: _recState.areaA,
      marketCtx: ctx,
      originImpactsMap: impactsMap,
      croptypes: ctx.croptypes || [],
      includeOutOfSeason: _recState.includeOut
    });

    const items = (ranked && ranked.items) || [];
    items.slice(0, 3).forEach(function (it) {
      const pref = it && it.forecast && it.forecast.originsUsed && it.forecast.originsUsed[0];
      if (pref && !impactsMap[pref] && !_originFetchTried.has(pref) && typeof amf.fetchOriginWeatherImpact === 'function') {
        _originFetchTried.add(pref);
        amf.fetchOriginWeatherImpact(pref).then(function () {
          if (_active === 'recommend') renderRecommendPanel_();
        }).catch(function () {});
      }
    });

    const presetDates = [
      { label: '今日', ymd: today },
      { label: '7日後', ymd: addDaysLocalYmd_(today, 7) },
      { label: '14日後', ymd: addDaysLocalYmd_(today, 14) },
      { label: '1ヶ月後', ymd: addDaysLocalYmd_(today, 30) },
      { label: '春まき(3/1)', ymd: nextSpringMarchYmd_(today) }
    ];
    const covers = ['露地', 'トンネル', '雨よけ', 'ハウス'];

    const medals = ['🥇 1位', '🥈 2位', '🥉 3位'];
    const suitBadge = function (it) {
      if (it.suitability === 'optimal') {
        return '<span style="background:#E8F5E9;color:#2E7D32;border:1px solid #A5D6A7;border-radius:999px;padding:1px 7px;font-size:10px;font-weight:800;">' + esc_(it.suitabilityLabel) + '</span>';
      }
      if (it.suitability === 'marginal') {
        return '<span style="background:#FFF8E1;color:#EF6C00;border:1px solid #FFE082;border-radius:999px;padding:1px 7px;font-size:10px;font-weight:800;">' + esc_(it.suitabilityLabel) + '</span>';
      }
      return '<span style="background:#ECEFF1;color:#607D8B;border:1px solid #CFD8DC;border-radius:999px;padding:1px 7px;font-size:10px;font-weight:800;">' + esc_(it.suitabilityLabel) + '</span>';
    };

    const topCardsHtml = items.slice(0, 3).map(function (it, idx) {
      const offBadge = it.isOffSeason
        ? '<span style="background:#FFEBEE;color:#C62828;border:1px solid #FFCDD2;border-radius:999px;padding:1px 7px;font-size:10px;font-weight:800;">🔥 端境期狙い</span>'
        : '';
      const profitColor = it.expectedGrossProfitYen >= 0 ? '#00695C' : '#C62828';
      const costTag = it.hasOrgCost ? '自社原価' : '標準原価';
      return [
        '<div style="background:#fff;border:1.5px solid ' + (idx === 0 ? '#00897B' : '#B2DFDB') + ';border-radius:10px;padding:10px 11px;display:flex;flex-direction:column;justify-content:space-between;gap:6px;">',
        '  <div>',
        '    <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;margin-bottom:4px;">',
        '      <span style="font-size:12px;font-weight:900;color:#004D40;">' + medals[idx] + ' ' + esc_(it.cropKey) + '</span>',
        '      <span style="font-size:10.5px;color:#546E7A;font-weight:700;">' + esc_(it.harvestLabel) + '</span>',
        '    </div>',
        '    <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;">' + suitBadge(it) + offBadge + '</div>',
        '    <div style="display:flex;justify-content:space-between;align-items:baseline;font-size:12px;margin-bottom:3px;">',
        '      <span style="color:#607D8B;">予想単価:</span>',
        '      <span style="font-weight:800;color:#1E293B;">' + fmtNum_(it.expectedPricePerKg) + '円/kg <span style="font-size:10.5px;color:' + (it.vsBasePct >= 105 ? '#C62828' : '#546E7A') + ';">(平年比' + it.vsBasePct + '%)</span></span>',
        '    </div>',
        '    <div style="display:flex;justify-content:space-between;align-items:baseline;font-size:12.5px;margin-bottom:4px;">',
        '      <span style="color:#607D8B;">予想粗利:</span>',
        '      <span style="font-weight:900;font-size:14px;color:' + profitColor + ';">' + esc_(fmtYen_(it.expectedGrossProfitYen)) + '</span>',
        '    </div>',
        '    <div style="font-size:10.5px;color:#64748B;">売上 ' + esc_(fmtYen_(it.expectedRevenueYen)) + ' − ' + costTag + ' ' + esc_(fmtYen_(it.estimatedCostYen)) + '（' + fmtNum_(it.expectedYieldKg) + 'kg）</div>',
        '    <div style="font-size:10.5px;color:#455A64;margin-top:4px;line-height:1.4;">' + esc_(it.reasonText || '') + '</div>',
        '  </div>',
        '  <div style="display:flex;gap:6px;margin-top:4px;">',
        '    <button type="button" class="market-rec-jump-fc" data-crop="' + esc_(it.cropKey) + '" style="flex:1;border:1px solid #80CBC4;background:#E0F2F1;color:#00695C;border-radius:6px;padding:5px 6px;font-size:11px;font-weight:800;cursor:pointer;">🔮 価格予測</button>',
        '    <button type="button" class="market-rec-jump-sim" data-crop="' + esc_(it.cropKey) + '" style="flex:1;border:1px solid #A5D6A7;background:#E8F5E9;color:#2E7D32;border-radius:6px;padding:5px 6px;font-size:11px;font-weight:800;cursor:pointer;">🌱 生育・施肥試算</button>',
        '  </div>',
        '</div>'
      ].join('');
    }).join('');

    const tableRowsHtml = items.length ? items.map(function (it, idx) {
      const pColor = it.expectedGrossProfitYen >= 0 ? '#00695C' : '#C62828';
      return [
        '<tr style="border-bottom:1px solid #f0f0f0;">',
        '  <td style="padding:7px 5px;text-align:center;font-weight:800;color:#37474F;">' + (idx + 1) + '</td>',
        '  <td style="padding:7px 5px;font-weight:700;color:#263238;">' + esc_(it.cropKey) + (it.isOffSeason ? ' <span style="font-size:10px;color:#C62828;">🔥端境</span>' : '') + '</td>',
        '  <td style="padding:7px 5px;white-space:nowrap;">' + suitBadge(it) + '</td>',
        '  <td style="padding:7px 5px;font-size:11px;color:#455A64;white-space:nowrap;">' + esc_(it.harvestLabel) + '</td>',
        '  <td style="padding:7px 5px;text-align:right;white-space:nowrap;font-weight:700;">' + fmtNum_(it.expectedPricePerKg) + '円<div style="font-size:10px;color:#78909C;">平年比' + it.vsBasePct + '%</div></td>',
        '  <td style="padding:7px 5px;text-align:right;white-space:nowrap;">' + esc_(fmtYen_(it.expectedRevenueYen)) + '</td>',
        '  <td style="padding:7px 5px;text-align:right;white-space:nowrap;color:#607D8B;">' + esc_(fmtYen_(it.estimatedCostYen)) + '<div style="font-size:9.5px;">' + (it.hasOrgCost ? '自社' : '標準') + '</div></td>',
        '  <td style="padding:7px 5px;text-align:right;white-space:nowrap;font-weight:800;color:' + pColor + ';">' + esc_(fmtYen_(it.expectedGrossProfitYen)) + '</td>',
        '  <td style="padding:7px 5px;text-align:center;white-space:nowrap;">',
        '    <button type="button" class="market-rec-jump-fc" data-crop="' + esc_(it.cropKey) + '" title="6ヶ月価格予測" style="border:1px solid #80CBC4;background:#E0F2F1;color:#00695C;border-radius:4px;padding:2px 5px;font-size:11px;cursor:pointer;">🔮</button>',
        '    <button type="button" class="market-rec-jump-sim" data-crop="' + esc_(it.cropKey) + '" title="生育・施肥試算" style="border:1px solid #A5D6A7;background:#E8F5E9;color:#2E7D32;border-radius:4px;padding:2px 5px;font-size:11px;cursor:pointer;margin-left:2px;">🌱</button>',
        '  </td>',
        '</tr>'
      ].join('');
    }).join('') : '<tr><td colspan="9" style="padding:18px;text-align:center;color:#90A4AE;">条件に合う播種適期品目がありません。「適期外も表示」をONにするか栽培条件（ハウス等）を変更してください。</td></tr>';

    wrap.innerHTML = [
      '<div style="background:#fff;border:1px solid #B2DFDB;border-radius:10px;padding:10px 12px;margin-bottom:10px;">',
      '  <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:8px;">',
      '    <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">',
      '      <span style="font-size:11.5px;font-weight:800;color:#37474F;">対象市場:</span>',
      enabledRegions.map(function (rKey) {
        const on = reg === rKey;
        const mConf = MARKETS[rKey] || {};
        const label = mConf.tabLabel || mConf.defaultMarket || rKey;
        return '<button type="button" class="market-rec-reg-btn" data-reg="' + esc_(rKey) + '" style="border:1px solid ' + (on ? '#00695C' : '#cfd8dc') + ';background:' + (on ? '#00695C' : '#fff') + ';color:' + (on ? '#fff' : '#455A64') + ';border-radius:6px;padding:4px 9px;font-size:11.5px;font-weight:700;cursor:pointer;">' + esc_(label) + '</button>';
      }).join(''),
      '    </div>',
      '    <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">',
      '      <span style="font-size:11.5px;font-weight:800;color:#37474F;">播種予定:</span>',
      '      <input type="date" id="marketRecDate" value="' + esc_(_recState.sowingDate) + '" style="border:1px solid #B2DFDB;border-radius:6px;padding:3px 7px;font-size:12px;" />',
      presetDates.map(function (p) {
        const on = _recState.sowingDate === p.ymd;
        return '<button type="button" class="market-rec-preset-btn" data-ymd="' + p.ymd + '" style="border:1px solid ' + (on ? '#00695C' : '#cfd8dc') + ';background:' + (on ? '#E0F2F1' : '#fff') + ';color:' + (on ? '#00695C' : '#546E7A') + ';border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;cursor:pointer;">' + p.label + '</button>';
      }).join(''),
      '    </div>',
      '  </div>',
      '  <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">',
      '    <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">',
      '      <span style="font-size:11.5px;font-weight:800;color:#37474F;">栽培条件:</span>',
      covers.map(function (c) {
        const on = _recState.cover === c;
        return '<button type="button" class="market-rec-cover-btn" data-cover="' + c + '" style="border:1px solid ' + (on ? '#00695C' : '#cfd8dc') + ';background:' + (on ? '#00695C' : '#fff') + ';color:' + (on ? '#fff' : '#455A64') + ';border-radius:6px;padding:4px 9px;font-size:11.5px;font-weight:700;cursor:pointer;">' + c + '</button>';
      }).join(''),
      '    </div>',
      '    <div style="display:flex;align-items:center;gap:5px;">',
      '      <span style="font-size:11.5px;font-weight:800;color:#37474F;">作付面積:</span>',
      '      <input type="number" id="marketRecArea" min="0.5" max="1000" step="0.5" value="' + esc_(_recState.areaA) + '" style="width:64px;border:1px solid #B2DFDB;border-radius:6px;padding:3px 6px;font-size:12px;text-align:right;" />',
      '      <span style="font-size:11.5px;color:#546E7A;">a（' + (_recState.areaA / 10).toFixed(1) + '反）</span>',
      '    </div>',
      '    <label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:#455A64;cursor:pointer;">',
      '      <input type="checkbox" id="marketRecOut"' + (_recState.includeOut ? ' checked' : '') + ' /> 適期外も表示',
      '    </label>',
      '  </div>',
      '</div>',
      topCardsHtml ? ('<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-bottom:10px;">' + topCardsHtml + '</div>') : '',
      '<div style="max-height:min(40vh,340px);overflow:auto;border:1px solid #e0e0e0;border-radius:8px;background:#fff;">',
      '  <table style="width:100%;border-collapse:collapse;font-size:11.5px;">',
      '    <thead style="position:sticky;top:0;background:#eceff1;z-index:1;">',
      '      <tr>',
      '        <th style="padding:7px 5px;border-bottom:1px solid #cfd8dc;">順位</th>',
      '        <th style="text-align:left;padding:7px 5px;border-bottom:1px solid #cfd8dc;">品目</th>',
      '        <th style="text-align:left;padding:7px 5px;border-bottom:1px solid #cfd8dc;">適期</th>',
      '        <th style="text-align:left;padding:7px 5px;border-bottom:1px solid #cfd8dc;">予想収穫期</th>',
      '        <th style="text-align:right;padding:7px 5px;border-bottom:1px solid #cfd8dc;">予想単価</th>',
      '        <th style="text-align:right;padding:7px 5px;border-bottom:1px solid #cfd8dc;">予想売上</th>',
      '        <th style="text-align:right;padding:7px 5px;border-bottom:1px solid #cfd8dc;">想定原価</th>',
      '        <th style="text-align:right;padding:7px 5px;border-bottom:1px solid #cfd8dc;">予想粗利</th>',
      '        <th style="text-align:center;padding:7px 5px;border-bottom:1px solid #cfd8dc;">連携</th>',
      '      </tr>',
      '    </thead>',
      '    <tbody>' + tableRowsHtml + '</tbody>',
      '  </table>',
      '</div>'
    ].join('');

    wrap.querySelectorAll('.market-rec-reg-btn').forEach(function (btn) {
      btn.onclick = function () {
        const nextReg = btn.getAttribute('data-reg') || 'tokyo';
        if (_recState.region === nextReg) return;
        _recState.region = nextReg;
        _fetchedAt.recommend = 0;
        loadMarket_('recommend', false);
      };
    });
    const dateEl = wrap.querySelector('#marketRecDate');
    if (dateEl) {
      dateEl.onchange = function () {
        if (dateEl.value) {
          _recState.sowingDate = dateEl.value;
          renderRecommendPanel_();
          renderLoadedStatus_('recommend', _cache.recommend);
        }
      };
    }
    wrap.querySelectorAll('.market-rec-preset-btn').forEach(function (btn) {
      btn.onclick = function () {
        _recState.sowingDate = btn.getAttribute('data-ymd') || today;
        renderRecommendPanel_();
        renderLoadedStatus_('recommend', _cache.recommend);
      };
    });
    wrap.querySelectorAll('.market-rec-cover-btn').forEach(function (btn) {
      btn.onclick = function () {
        _recState.cover = btn.getAttribute('data-cover') || '露地';
        renderRecommendPanel_();
        renderLoadedStatus_('recommend', _cache.recommend);
      };
    });
    const areaEl = wrap.querySelector('#marketRecArea');
    if (areaEl) {
      areaEl.onchange = function () {
        const v = Number(areaEl.value);
        if (isFinite(v) && v > 0) {
          _recState.areaA = Math.max(0.5, Math.min(1000, v));
          renderRecommendPanel_();
          renderLoadedStatus_('recommend', _cache.recommend);
        }
      };
    }
    const outEl = wrap.querySelector('#marketRecOut');
    if (outEl) {
      outEl.onchange = function () {
        _recState.includeOut = !!outEl.checked;
        renderRecommendPanel_();
      };
    }
    wrap.querySelectorAll('.market-rec-jump-fc').forEach(function (btn) {
      btn.onclick = function () {
        const crop = btn.getAttribute('data-crop') || 'キャベツ';
        const enabled = _displaySettings.enabledMarkets || ['tokyo', 'osaka'];
        let targetTab = enabled.find(function (k) { return resolveDataRegion_(k) === reg; }) || reg;
        if (!MARKETS[targetTab]) targetTab = 'tokyo';
        _active = targetTab;
        _historyItem[reg] = crop;
        _historySelectedIdx = -1;
        _viewMode = 'chart';
        _chartTab = 'forecast';
        applyActiveChrome_();
        const cached = getDailyData_(targetTab, _selectedDate);
        if (cached && Array.isArray(cached.items)) {
          renderActiveView_();
          renderLoadedStatus_(targetTab, cached);
        } else {
          loadMarket_(targetTab, false);
        }
      };
    });
    wrap.querySelectorAll('.market-rec-jump-sim').forEach(function (btn) {
      btn.onclick = function () {
        const crop = btn.getAttribute('data-crop') || 'キャベツ';
        MarketInfo.close();
        if (typeof window.openAgriGrowthCareModal === 'function') {
          window.openAgriGrowthCareModal({
            mode: 'sim',
            cropName: crop,
            sowingDate: _recState.sowingDate,
            fieldCondition: _recState.cover,
            areaA: _recState.areaA
          });
        }
      };
    });
  }

  function renderLoadedStatus_(key, data) {
    if (data && data.warning) {
      setStatus_(data.warning, false, false);
      return;
    }
    if (key === 'recommend') {
      setStatus_('播種予定 ' + (_recState.sowingDate || todayYmd_()) + '（' + _recState.cover + '・' + _recState.areaA + 'a）の逆算収益ランキングを表示中', false, false);
      return;
    }
    if (key === 'fertilizer') {
      const jpCnt = ((data && data.jpIndexSeries) || []).length;
      const intlCnt = ((data && data.intlRawSeries) || []).length;
      const live = (data && data.liveSources) || {};
      const liveCount = ['maff', 'worldBank', 'fx', 'zennoh'].filter(function (k) { return !!live[k]; }).length;
      setStatus_('国内' + jpCnt + '品目・国際原料' + intlCnt + '品目を表示中（ライブ取得 ' + liveCount + '/4ソース）', false, false);
      return;
    }
    const selected = getSelectedSet_(key);
    const total = data && data.count != null ? data.count : ((data && data.items) || []).length;
    if (selected.size) {
      setStatus_(selected.size + '品目を選択中（全' + total + '品目）', false, false);
    } else {
      setStatus_(total + '品目を表示しています', false, false);
    }
  }

  function resolveMarketApi_(key) {
    const reg = resolveDataRegion_(key);
    const conf = MARKETS[reg] || MARKETS[key] || {};
    if (reg === 'tokyo') {
      return { getAction: 'getTokyoMarketDaily', importAction: 'importTokyoMarketDaily', baseParams: { market: '大田' } };
    }
    if (reg === 'osaka') {
      return { getAction: 'getOsakaMarketDaily', importAction: 'importOsakaMarketDaily', baseParams: { ichiba: 1 } };
    }
    return {
      getAction: 'getRegionalMarketDaily',
      importAction: 'importRegionalMarketDaily',
      baseParams: { region: reg, market: conf.defaultMarket || '' }
    };
  }

  async function fetchDailyForDate_(key, targetDate, refresh, isBgYoY) {
    const conf = MARKETS[key];
    if (!conf) return null;
    const dataRegion = resolveDataRegion_(key);
    const dk = dailyCacheKey_(dataRegion, targetDate);

    if (!refresh && _cache[dk] && _fetchedAt[dk] && (Date.now() - _fetchedAt[dk] < AUTO_CACHE_TTL_MS)) {
      const cachedDate = fmtDateLabel_(_cache[dk].date);
      if (targetDate || (cachedDate && cachedDate !== '—' && cachedDate >= todayYmd_() && _cache[dk].source !== 'sheet-fallback')) {
        if (!isBgYoY && key === _active && (targetDate || '') === (_selectedDate || '')) {
          applyActiveChrome_();
          renderActiveView_();
          renderLoadedStatus_(key, _cache[dk]);
        }
        return _cache[dk];
      }
    }
    if (_loading[dk]) return null;

    _loading[dk] = true;
    _loadingRefresh[dk] = !!refresh;
    if (!isBgYoY && key === _active && (targetDate || '') === (_selectedDate || '')) {
      applyActiveChrome_();
      renderActiveView_();
      setStatus_(loadingStatusMessage_(key), false, true);
    }

    try {
      const api = resolveMarketApi_(key);
      const params = Object.assign({}, api.baseParams, { refresh: !!refresh }, targetDate ? { date: targetDate, nearDate: true } : {});
      const data = await callMarketGas_(refresh ? api.importAction : api.getAction, params);
      _cache[dk] = data || null;
      _fetchedAt[dk] = Date.now();
      if (refresh) {
        _autoRefreshed[dk] = true;
        clearHistoryCacheForRegion_(dataRegion);
      }
      _loading[dk] = false;
      _loadingRefresh[dk] = false;

      if (isBgYoY) {
        if (key === _active && _viewMode === 'table' && _compareYoY) {
          renderActiveTable_();
        }
        return data || null;
      }

      if (key === _active && (targetDate || '') === (_selectedDate || '')) {
        applyActiveChrome_();
        renderActiveView_();
        renderLoadedStatus_(key, data);
      }
      if (!targetDate) {
        const dataDate = fmtDateLabel_(data && data.date);
        const isStaleDate = !dataDate || dataDate === '—' || dataDate < todayYmd_();
        const isFallback = !!(data && data.source === 'sheet-fallback');
        if (!refresh && !_autoRefreshed[dk] && (isStaleDate || isFallback)) {
          _autoRefreshed[dk] = true;
          setTimeout(function () { fetchDailyForDate_(key, '', true, false); }, 50);
        }
      }
      return data || null;
    } catch (err) {
      console.warn(key + ' market load failed', err);
      _loading[dk] = false;
      _loadingRefresh[dk] = false;
      if (isBgYoY) {
        _fetchedAt[dk] = Date.now(); // 失敗時は無限再試行を防ぐ
        if (key === _active && _viewMode === 'table' && _compareYoY) {
          renderActiveTable_();
        }
        return null;
      }
      applyActiveChrome_();
      if (key === _active && (targetDate || '') === (_selectedDate || '')) {
        renderItemChips_();
        let msg = String((err && err.message) || err || '取得に失敗しました');
        msg = msg.replace(/^Error:\s*/i, '').replace(/^Exception:\s*/i, '');
        if (/大阪/.test(msg) || dataRegion === 'osaka') {
          if (/障害|503|取得できません|Failed to fetch|タイムアウト|Aborted|timeout/i.test(msg)) {
            msg = '大阪市公式日報サイトに接続できません（農水省統計・東京タブをご利用いただけます）。';
          }
        } else if (dataRegion === 'tokyo' && /取得できません|Failed to fetch|タイムアウト|Aborted|timeout/i.test(msg)) {
          msg = '東京都日報の取得に失敗しました。通信が混み合っているか、当日分が未公開の可能性があります。「更新」で再試行してください。';
        }
        setStatus_(msg, true, false);
        if (_cache[dk]) {
          renderActiveView_();
        } else {
          renderMarketMeta_();
          const colSpan = _compareYoY ? 7 : 6;
          const help = targetDate
            ? esc_(msg)
            : (dataRegion === 'osaka'
              ? '大阪市公式サイト障害の可能性があります。東京・他地域タブをお試しください。'
              : '取得に失敗しました。「更新」で再試行するか、しばらくしてから開いてください。');
          const tbody = document.getElementById('marketActiveTbody');
          if (tbody) {
            tbody.innerHTML = '<tr><td colspan="' + colSpan + '" style="padding:16px;text-align:center;color:#c62828;">' + help + '</td></tr>';
          }
          const chartPanel = document.getElementById('marketChartPanel');
          if (chartPanel && _viewMode === 'chart') {
            chartPanel.innerHTML = '<div style="padding:20px;text-align:center;color:#c62828;font-size:12px;">' + help + '</div>';
          }
        }
      }
      return null;
    } finally {
      _loading[dk] = false;
      _loadingRefresh[dk] = false;
      applyActiveChrome_();
    }
  }

  async function loadMarket_(key, refresh) {
    const conf = MARKETS[key];
    if (!conf) return;
    ensurePanelDom_();
    if (key === 'recommend') {
      if (_loading.recommend) return;
      if (!refresh && _forecastCtxCache[_recState.region] && _fetchedAt.recommend && (Date.now() - _fetchedAt.recommend < AUTO_CACHE_TTL_MS)) {
        applyActiveChrome_();
        if (_active === 'recommend') {
          renderActiveView_();
          renderLoadedStatus_('recommend', _cache.recommend);
        }
        return;
      }
      _loading.recommend = true;
      _loadingRefresh.recommend = !!refresh;
      applyActiveChrome_();
      if (_active === 'recommend') {
        renderActiveView_();
        setStatus_(loadingStatusMessage_('recommend'), false, true);
      }
      try {
        const ctx = await ensureForecastContextLoaded_(_recState.region, !!refresh);
        _cache.recommend = ctx || null;
        _fetchedAt.recommend = Date.now();
      } finally {
        _loading.recommend = false;
        _loadingRefresh.recommend = false;
        applyActiveChrome_();
        if (_active === 'recommend') {
          renderActiveView_();
          renderLoadedStatus_('recommend', _cache.recommend);
        }
      }
      return;
    }
    if (key === 'fertilizer') {
      if (_loading.fertilizer) return;
      if (!refresh && _cache[key] && _fetchedAt[key] && (Date.now() - _fetchedAt[key] < FERT_CACHE_TTL_MS)) {
        applyActiveChrome_();
        if (key === _active) {
          renderActiveView_();
          renderLoadedStatus_(key, _cache[key]);
        }
        return;
      }
      _loading.fertilizer = true;
      _loadingRefresh.fertilizer = !!refresh;
      applyActiveChrome_();
      if (key === _active) {
        renderActiveView_();
        setStatus_(loadingStatusMessage_(key), false, true);
      }
      try {
        const params = Object.assign({}, conf.getParams || {}, { refresh: !!refresh });
        const data = await callMarketGas_(refresh ? conf.importAction : conf.getAction, params);
        _cache.fertilizer = data || null;
        _fetchedAt.fertilizer = Date.now();
        if (refresh) _autoRefreshed.fertilizer = true;
        _loading.fertilizer = false;
        _loadingRefresh.fertilizer = false;
        applyActiveChrome_();
        if (key === _active) {
          renderActiveView_();
          renderLoadedStatus_(key, data);
        }
      } catch (err) {
        console.warn('fertilizer market load failed', err);
        _loading.fertilizer = false;
        _loadingRefresh.fertilizer = false;
        applyActiveChrome_();
        if (key === _active) {
          let msg = String((err && err.message) || err || '取得に失敗しました').replace(/^Error:\s*/i, '').replace(/^Exception:\s*/i, '');
          msg = '肥料価格動向の取得に失敗しました。「更新」で再試行してください。（' + msg + '）';
          setStatus_(msg, true, false);
          if (_cache.fertilizer) {
            renderActiveView_();
          } else {
            renderMarketMeta_();
            const fertPanel = document.getElementById('marketFertilizerPanel');
            if (fertPanel) {
              fertPanel.innerHTML = '<div style="background:#fff;border:1px solid #ef9a9a;border-radius:8px;padding:20px;text-align:center;color:#c62828;font-size:12px;">' + esc_(msg) + '</div>';
            }
          }
        }
      } finally {
        _loading.fertilizer = false;
        _loadingRefresh.fertilizer = false;
        applyActiveChrome_();
      }
      return;
    }

    return fetchDailyForDate_(key, _selectedDate, refresh, false);
  }

  function bindChrome() {
    const closeBtn = document.getElementById('marketModalClose');
    if (closeBtn) closeBtn.onclick = function () { MarketInfo.close(); };

    const backdrop = document.getElementById('cropMarketModal');
    if (backdrop && !backdrop.dataset.marketBound) {
      backdrop.dataset.marketBound = '1';
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) MarketInfo.close();
      });
    }
  }

  const MarketInfo = {
    open(initialMarket) {
      const modal = document.getElementById('cropMarketModal');
      if (!modal) return;
      _settingsOpen = false;
      if (initialMarket && MARKETS[initialMarket]) {
        _active = initialMarket;
        _userPickedTabInOpen = true;
      } else if (!_userPickedTabInOpen) {
        _active = _displaySettings.defaultMarket || (_displaySettings.enabledMarkets && _displaySettings.enabledMarkets[0]) || 'tokyo';
      }
      bindChrome();
      ensurePanelDom_();
      applyActiveChrome_();
      modal.style.display = 'flex';
      syncDisplaySettingsFromServer_();
      if (isDailyLoading_(_active, _selectedDate)) {
        renderActiveLoadingView_();
      } else {
        if (_active === 'fertilizer' || _active === 'recommend') {
          const ttl = _active === 'fertilizer' ? FERT_CACHE_TTL_MS : AUTO_CACHE_TTL_MS;
          if (_fetchedAt[_active] && (Date.now() - _fetchedAt[_active] > ttl)) {
            _autoRefreshed[_active] = false;
          }
        } else {
          const dk = dailyCacheKey_(resolveDataRegion_(_active), _selectedDate);
          if (_fetchedAt[dk] && (Date.now() - _fetchedAt[dk] > AUTO_CACHE_TTL_MS)) {
            _autoRefreshed[dk] = false;
          }
        }
        loadMarket_(_active, false);
      }
    },

    close() {
      const modal = document.getElementById('cropMarketModal');
      if (modal) modal.style.display = 'none';
    },

    openItem() {
      MarketInfo.open();
    },

    refresh() {
      return loadMarket_(_active, true);
    }
  };

  window.MarketInfo = MarketInfo;
})();
