/* ============================================================================
 * 情熱MAP スプレッドシート対話型インポーター（sheet-importer.js）
 * - .xlsx / .xls / .csv ファイル読込 & Google スプレッドシート URL 読込
 * - シート選択 → 列複数選択＆マッピング → 丸ごとシート保存＆差分取込
 * - 対象: 栽培管理 / 育苗管理 / 定植記録
 * - 保存済みシート閲覧・差分再読込・取込履歴一括取消
 * ============================================================================ */
(function (global) {
  'use strict';

  var XLSX_CDN_URLS = [
    'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
    'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/package/dist/xlsx.full.min.js'
  ];
  var xlsxLoadPromise_ = null;

  var TARGET_SCHEMAS = {
    cultivation: {
      key: 'cultivation',
      title: '🌱 栽培管理',
      desc: '圃場名・定植日・防除日(複数)・中耕日(複数)・収穫日＋その他を作業記録へ取込',
      fields: [
        { key: 'fieldName', label: '圃場名', multi: false, type: 'text', required: true, aliases: ['圃場名', 'ほ場名', '圃場', 'ほ場', '畑名', '畑', '定植場所', '場所', 'field'] },
        { key: 'cropName', label: '作物名（任意）', multi: false, type: 'text', required: false, aliases: ['作物名', '作物', '品目', '野菜'] },
        { key: 'variety', label: '品種名（任意）', multi: false, type: 'text', required: false, aliases: ['品種名', '品種'] },
        { key: 'plantingDate', label: '定植日', multi: false, type: 'date', required: false, aliases: ['定植日', '定植', '植付日', '植付', '植え付け'] },
        { key: 'pestDates', label: '防除日（複数可）', multi: true, type: 'date', required: false, aliases: ['防除', '農薬', '散布', '殺虫', '殺菌', '消毒'] },
        { key: 'cultivationDates', label: '中耕日（複数可）', multi: true, type: 'date', required: false, aliases: ['中耕', '土寄せ', '培土', '除草', '管理機'] },
        { key: 'harvestDate', label: '収穫日（複数可）', multi: true, type: 'date', required: false, aliases: ['収穫日', '収穫', '出荷開始', '収穫開始', '収穫終了'] },
        { key: 'other', label: 'その他（複数可）', multi: true, type: 'any', required: false, aliases: ['備考', 'メモ', 'その他', 'コメント', '特記'] }
      ]
    },
    nursery: {
      key: 'nursery',
      title: '🪴 育苗管理',
      desc: '播種日・タグ・品種名・枝番・区画名・方向・潅注日(複数)を育苗/作業記録へ取込',
      fields: [
        { key: 'sowingDate', label: '播種日', multi: false, type: 'date', required: true, aliases: ['播種日', '播種', '種まき', '種蒔'] },
        { key: 'tag', label: 'タグ', multi: false, type: 'text', required: false, aliases: ['タグ', 'tag', 'ＴＡＧ', 'ロット', '番号'] },
        { key: 'variety', label: '品種名', multi: false, type: 'text', required: false, aliases: ['品種名', '品種'] },
        { key: 'branchNo', label: '枝番', multi: false, type: 'text', required: false, aliases: ['枝番', '枝', 'えだばん', 'branch'] },
        { key: 'sectionName', label: '区画名', multi: false, type: 'text', required: false, aliases: ['区画名', '区画', '育苗場所', '苗場所', 'ハウス', '棟', '場所'] },
        { key: 'direction', label: '方向', multi: false, type: 'text', required: false, aliases: ['方向', '向き', '方角', '南北', '東西', '列方向'] },
        { key: 'drenchDates', label: '潅注日（複数可）', multi: true, type: 'date', required: false, aliases: ['潅注', '灌注', 'かん注', 'カン注', '灌水', '潅水', '液肥'] },
        { key: 'cropName', label: '作物名（任意）', multi: false, type: 'text', required: false, aliases: ['作物名', '作物', '品目'] },
        { key: 'trays', label: '枚数（任意）', multi: false, type: 'number', required: false, aliases: ['枚数', 'トレイ', 'トレー', 'セルトレイ', '箱数'] },
        { key: 'other', label: 'その他（複数可）', multi: true, type: 'any', required: false, aliases: ['備考', 'メモ', 'その他'] }
      ]
    },
    planting: {
      key: 'planting',
      title: '🌿 定植記録',
      desc: '作物名・タグ・苗の播種日・品種名・苗の場所・定植日・定植場所・方向・開始畝・終了畝・枚数を取込',
      fields: [
        { key: 'cropName', label: '作物名', multi: false, type: 'text', required: false, aliases: ['作物名', '作物', '品目'] },
        { key: 'tag', label: 'タグ', multi: false, type: 'text', required: false, aliases: ['タグ', 'tag', 'ＴＡＧ'] },
        { key: 'sowingDate', label: '苗の播種日', multi: false, type: 'date', required: false, aliases: ['苗の播種日', '苗播種日', '播種日', '播種'] },
        { key: 'variety', label: '品種名', multi: false, type: 'text', required: false, aliases: ['品種名', '品種'] },
        { key: 'nurseryLocation', label: '苗の場所', multi: false, type: 'text', required: false, aliases: ['苗の場所', '苗場所', '育苗場所', '育苗区画', '区画'] },
        { key: 'plantingDate', label: '定植日', multi: false, type: 'date', required: true, aliases: ['定植日', '定植', '植付日', '植付'] },
        { key: 'plantingLocation', label: '定植場所', multi: false, type: 'text', required: true, aliases: ['定植場所', '圃場名', '圃場', 'ほ場', '定植圃場', '畑'] },
        { key: 'direction', label: '方向', multi: false, type: 'text', required: false, aliases: ['方向', '向き', '方角'] },
        { key: 'startRidge', label: '開始畝', multi: false, type: 'text', required: false, aliases: ['開始畝', '畝開始', '始畝', '開始うね', '開始'] },
        { key: 'endRidge', label: '終了畝', multi: false, type: 'text', required: false, aliases: ['終了畝', '畝終了', '終畝', '終了うね', '終了'] },
        { key: 'trays', label: '枚数', multi: false, type: 'number', required: false, aliases: ['枚数', 'トレイ', 'トレー', '使用枚数', '使用トレイ'] },
        { key: 'other', label: 'その他（複数可）', multi: true, type: 'any', required: false, aliases: ['備考', 'メモ', 'その他'] }
      ]
    }
  };

  // =========================================================================
  // 共通ユーティリティ・パーサー・日付・ハッシュ・差分計算
  // =========================================================================

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normText(s) {
    return String(s == null ? '' : s)
      .replace(/\u3000/g, ' ')
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
      })
      .trim();
  }

  function normFieldKey(s) {
    return normText(s).replace(/[\s\-_ー・]/g, '').toLowerCase();
  }

  function hashStr(str) {
    var s = String(str || '');
    var h1 = 0x811c9dc5;
    var h2 = 0x01000193;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= (c + i);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return 'h_' + (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }

  function isValidYmd(y, m, d) {
    if (!(y >= 1990 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && (dt.getUTCMonth() + 1) === m && dt.getUTCDate() === d;
  }

  function fmtYmd(y, m, d) {
    if (!isValidYmd(y, m, d)) return '';
    return String(y) + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  function parseFlexibleDate(raw, defaultYear) {
    if (raw == null || raw === '') return '';
    if (raw instanceof Date && !isNaN(raw.getTime())) {
      return fmtYmd(raw.getFullYear(), raw.getMonth() + 1, raw.getDate());
    }
    var defY = Number(defaultYear) || new Date().getFullYear();

    // Excel シリアル値（数値 25000〜65000 程度: 1968〜2077年）
    if (typeof raw === 'number' && isFinite(raw)) {
      if (raw >= 25000 && raw <= 65000) {
        var utcMs = Date.UTC(1899, 11, 30) + Math.floor(raw) * 86400000;
        var dObj = new Date(utcMs);
        return fmtYmd(dObj.getUTCFullYear(), dObj.getUTCMonth() + 1, dObj.getUTCDate());
      }
      return '';
    }

    var s = normText(raw);
    if (!s) return '';

    if (/^\d{5}(\.\d+)?$/.test(s)) {
      var serial = Number(s);
      if (serial >= 25000 && serial <= 65000) {
        var ms = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000;
        var dt = new Date(ms);
        return fmtYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      }
    }

    // 和暦: R8.4.1 / 令和8年4月1日 / H31/4/1
    var eraM = s.match(/^(令和|R|平成|H)\s*(元|\d{1,2})\s*[年\.\/\-]\s*(\d{1,2})\s*[月\.\/\-]\s*(\d{1,2})\s*日?$/i);
    if (eraM) {
      var era = eraM[1].toUpperCase();
      var eraY = eraM[2] === '元' ? 1 : Number(eraM[2]);
      var baseY = (era === '令和' || era === 'R') ? 2018 : 1988;
      return fmtYmd(baseY + eraY, Number(eraM[3]), Number(eraM[4]));
    }

    // YYYY-MM-DD / YYYY/M/D / YYYY.M.D / YYYY年M月D日
    var fullM = s.match(/^(\d{4})\s*[年\.\/\-]\s*(\d{1,2})\s*[月\.\/\-]\s*(\d{1,2})\s*日?(?:\s+.*)?$/);
    if (fullM) {
      return fmtYmd(Number(fullM[1]), Number(fullM[2]), Number(fullM[3]));
    }

    // M/D / M-D / M月D日
    var mdM = s.match(/^(\d{1,2})\s*[月\.\/\-]\s*(\d{1,2})\s*日?(?:\s+.*)?$/);
    if (mdM) {
      return fmtYmd(defY, Number(mdM[1]), Number(mdM[2]));
    }

    return '';
  }

  function parseNumberVal(raw) {
    if (raw == null || raw === '') return null;
    if (typeof raw === 'number') return isFinite(raw) ? raw : null;
    var s = normText(raw).replace(/[,，\s枚本株個箱]/g, '');
    if (!s) return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  function scoreDecodedText(text) {
    var s = String(text || '');
    var rep = (s.match(/\uFFFD/g) || []).length;
    var jp = (s.match(/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/g) || []).length;
    return jp * 2 - rep * 20;
  }

  function decodeCsvArrayBuffer(buffer) {
    var bytes = new Uint8Array(buffer);
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    var utf8 = new TextDecoder('utf-8').decode(bytes);
    var sjis = '';
    try {
      sjis = new TextDecoder('shift-jis').decode(bytes);
    } catch (e) {
      return utf8;
    }
    return scoreDecodedText(sjis) > scoreDecodedText(utf8) ? sjis : utf8;
  }

  function parseCsvText(text) {
    var src = String(text || '').replace(/^\uFEFF/, '');
    var rows = [];
    var curRow = [];
    var curVal = '';
    var inQuotes = false;

    for (var i = 0; i < src.length; i++) {
      var ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') {
            curVal += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          curVal += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        curRow.push(curVal);
        curVal = '';
      } else if (ch === '\r') {
        if (src[i + 1] === '\n') i++;
        curRow.push(curVal);
        rows.push(curRow);
        curRow = [];
        curVal = '';
      } else if (ch === '\n') {
        curRow.push(curVal);
        rows.push(curRow);
        curRow = [];
        curVal = '';
      } else {
        curVal += ch;
      }
    }
    if (curVal.length > 0 || curRow.length > 0) {
      curRow.push(curVal);
      rows.push(curRow);
    }
    return rows.filter(function (r) {
      return r.some(function (cell) { return String(cell || '').trim() !== ''; });
    });
  }

  function normalizeMatrix(rawRows) {
    var list = Array.isArray(rawRows) ? rawRows : [];
    var maxCols = 0;
    for (var i = 0; i < list.length; i++) {
      if (Array.isArray(list[i]) && list[i].length > maxCols) {
        maxCols = list[i].length;
      }
    }
    var out = [];
    for (var r = 0; r < list.length; r++) {
      var row = Array.isArray(list[r]) ? list[r] : [];
      var normRow = [];
      var hasContent = false;
      for (var c = 0; c < maxCols; c++) {
        var v = row[c];
        if (v == null) {
          normRow.push('');
        } else if (typeof v === 'number' || typeof v === 'boolean') {
          normRow.push(v);
          hasContent = true;
        } else {
          var s = String(v).trim();
          normRow.push(s);
          if (s !== '') hasContent = true;
        }
      }
      if (hasContent) out.push(normRow);
    }
    return out;
  }

  function autoDetectHeaderRow(matrix) {
    var rows = Array.isArray(matrix) ? matrix : [];
    var limit = Math.min(rows.length, 15);
    var bestIdx = 0;
    var bestScore = -1;
    var keywords = ['圃場', 'ほ場', '定植', '播種', '品種', 'タグ', 'tag', '作物', '防除', '中耕', '収穫', '潅注', '灌注', '枝番', '区画', '畝', '枚数'];
    for (var i = 0; i < limit; i++) {
      var r = rows[i] || [];
      var strCount = 0;
      var kwHit = 0;
      for (var c = 0; c < r.length; c++) {
        var cell = r[c];
        if (cell === '' || cell == null) continue;
        if (typeof cell === 'string') {
          strCount++;
          var low = normText(cell).toLowerCase();
          for (var k = 0; k < keywords.length; k++) {
            if (low.indexOf(keywords[k]) >= 0) {
              kwHit++;
              break;
            }
          }
        }
      }
      var score = kwHit * 5 + strCount;
      if (score > bestScore && strCount >= 2) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function buildHeadersAndDataRows(matrix, headerRowIndex) {
    var rows = Array.isArray(matrix) ? matrix : [];
    var hIdx = Math.max(0, Math.min(Number(headerRowIndex) || 0, Math.max(0, rows.length - 1)));
    var rawH = rows[hIdx] || [];
    var colCount = 0;
    for (var i = 0; i < rows.length; i++) {
      if (Array.isArray(rows[i]) && rows[i].length > colCount) colCount = rows[i].length;
    }
    var headers = [];
    var seen = {};
    for (var c = 0; c < colCount; c++) {
      var base = normText(rawH[c]);
      if (!base) base = '列' + (c + 1);
      if (seen[base]) {
        seen[base]++;
        headers.push(base + ' (' + seen[base] + ')');
      } else {
        seen[base] = 1;
        headers.push(base);
      }
    }
    var dataRows = rows.slice(hIdx + 1).map(function (r) {
      var arr = [];
      for (var c = 0; c < colCount; c++) {
        arr.push(r[c] != null ? r[c] : '');
      }
      return arr;
    }).filter(function (r) {
      return r.some(function (cell) { return String(cell == null ? '' : cell).trim() !== ''; });
    });
    return { headers: headers, dataRows: dataRows, headerRowIndex: hIdx };
  }

  function autoDetectTargetType(sheetName, headers) {
    var sn = normText(sheetName).toLowerCase();
    var joined = (headers || []).map(normText).join(' ').toLowerCase();
    if (/育苗|播種/.test(sn) || (/枝番/.test(joined) && /潅注|灌注/.test(joined)) || (/播種日/.test(joined) && !/定植場所|開始畝/.test(joined))) {
      return 'nursery';
    }
    if (/定植/.test(sn) || /開始畝|終了畝|定植場所|苗の場所/.test(joined)) {
      return 'planting';
    }
    return 'cultivation';
  }

  function autoMapColumns(headers, targetType) {
    var schema = TARGET_SCHEMAS[targetType] || TARGET_SCHEMAS.cultivation;
    var mapping = {}; // colIndex -> { selected: boolean, fieldKey: string }
    var usedSingleFields = {};

    for (var c = 0; c < (headers || []).length; c++) {
      var h = normText(headers[c]);
      var hLow = h.toLowerCase();
      var matchedKey = '';
      var bestScore = 0;

      for (var f = 0; f < schema.fields.length; f++) {
        var fd = schema.fields[f];
        if (!fd.multi && usedSingleFields[fd.key]) continue;
        for (var a = 0; a < fd.aliases.length; a++) {
          var alias = normText(fd.aliases[a]).toLowerCase();
          if (!alias) continue;
          var score = 0;
          if (hLow === alias) score = 100 + alias.length;
          else if (hLow.indexOf(alias) >= 0) score = 50 + alias.length;
          if (score > bestScore) {
            bestScore = score;
            matchedKey = fd.key;
          }
        }
      }

      if (matchedKey) {
        var matchedDef = schema.fields.find(function (x) { return x.key === matchedKey; });
        if (matchedDef && !matchedDef.multi) {
          usedSingleFields[matchedKey] = true;
        }
        mapping[c] = { selected: true, fieldKey: matchedKey };
      } else {
        mapping[c] = { selected: false, fieldKey: 'other' };
      }
    }
    return mapping;
  }

  function getSelectedColumns(headers, columnMapping) {
    var cols = [];
    for (var c = 0; c < (headers || []).length; c++) {
      var m = columnMapping && columnMapping[c];
      if (m && m.selected) {
        cols.push({ colIndex: c, header: headers[c], fieldKey: m.fieldKey || 'other' });
      }
    }
    return cols;
  }

  function buildFieldLookupMap(fields) {
    var byExact = {};
    var byNorm = {};
    (fields || []).forEach(function (f) {
      if (!f || !f.name) return;
      var exact = normText(f.name);
      var norm = normFieldKey(f.name);
      if (exact && !byExact[exact]) byExact[exact] = f;
      if (norm && !byNorm[norm]) byNorm[norm] = f;
    });
    return { byExact: byExact, byNorm: byNorm };
  }

  function resolveFieldFromLookup(name, lookup) {
    var raw = normText(name);
    if (!raw || !lookup) return null;
    if (lookup.byExact[raw]) return lookup.byExact[raw];
    var nk = normFieldKey(raw);
    if (lookup.byNorm[nk]) return lookup.byNorm[nk];
    return null;
  }

  function formatCellForDisplay(raw, fieldType, defaultYear) {
    if (raw == null || raw === '') return '';
    if (fieldType === 'date') {
      var ymd = parseFlexibleDate(raw, defaultYear);
      return ymd || normText(raw);
    }
    if (typeof raw === 'number') return String(raw);
    return normText(raw);
  }

  function computeDiffAndBuildRecords(opts) {
    var headers = opts.headers || [];
    var dataRows = opts.dataRows || [];
    var targetType = opts.targetType || 'cultivation';
    var columnMapping = opts.columnMapping || {};
    var workbookId = String(opts.workbookId || 'wb');
    var wbShort = hashStr(workbookId).slice(0, 10);
    var defaultYear = Number(opts.defaultYear) || new Date().getFullYear();
    var defaultCrop = normText(opts.defaultCrop || '');
    var otherAsWorkRecord = opts.otherAsWorkRecord !== false;
    var includeNurseryDrenchWork = opts.includeNurseryDrenchWork !== false;
    var prevImportedRowKeys = opts.prevImportedRowKeys || {};
    var fieldLookup = buildFieldLookupMap(opts.fields || []);
    var schema = TARGET_SCHEMAS[targetType] || TARGET_SCHEMAS.cultivation;
    var fieldTypeMap = {};
    schema.fields.forEach(function (fd) { fieldTypeMap[fd.key] = fd.type; });

    var selectedCols = getSelectedColumns(headers, columnMapping);
    var keyCountMap = {};
    var previewRows = [];

    for (var r = 0; r < dataRows.length; r++) {
      var row = dataRows[r] || [];
      var vals = {
        single: {},
        multi: {
          pestDates: [],
          cultivationDates: [],
          harvestDate: [],
          drenchDates: [],
          other: []
        }
      };
      var hashParts = [];
      var hasAnySelectedValue = false;

      for (var s = 0; s < selectedCols.length; s++) {
        var col = selectedCols[s];
        var rawVal = row[col.colIndex];
        var fType = fieldTypeMap[col.fieldKey] || 'any';
        var strVal = formatCellForDisplay(rawVal, fType, defaultYear);
        if (strVal !== '') hasAnySelectedValue = true;
        hashParts.push(col.colIndex + ':' + col.fieldKey + '=' + strVal);

        if (col.fieldKey === 'pestDates' || col.fieldKey === 'cultivationDates' || col.fieldKey === 'harvestDate' || col.fieldKey === 'drenchDates' || col.fieldKey === 'other') {
          if (strVal !== '') {
            var parsedDate = parseFlexibleDate(rawVal, defaultYear);
            vals.multi[col.fieldKey].push({
              colIndex: col.colIndex,
              header: col.header,
              raw: normText(rawVal),
              date: parsedDate,
              display: parsedDate || normText(rawVal)
            });
          }
        } else if (strVal !== '' && !vals.single[col.fieldKey]) {
          vals.single[col.fieldKey] = {
            colIndex: col.colIndex,
            header: col.header,
            raw: rawVal,
            text: normText(rawVal),
            date: fType === 'date' ? parseFlexibleDate(rawVal, defaultYear) : '',
            number: fType === 'number' ? parseNumberVal(rawVal) : null
          };
        }
      }

      if (!hasAnySelectedValue) continue;

      var rowHash = hashStr(hashParts.join('|'));
      var baseRowKey = '';
      if (targetType === 'cultivation') {
        var cField = vals.single.fieldName ? vals.single.fieldName.text : '';
        var cPlant = vals.single.plantingDate ? (vals.single.plantingDate.date || vals.single.plantingDate.text) : '';
        var cVar = vals.single.variety ? vals.single.variety.text : '';
        baseRowKey = [cField, cPlant, cVar].join('|');
        if (!cField && !cPlant && !cVar) baseRowKey = 'row_' + r;
      } else if (targetType === 'nursery') {
        var nSow = vals.single.sowingDate ? (vals.single.sowingDate.date || vals.single.sowingDate.text) : '';
        var nTag = vals.single.tag ? vals.single.tag.text : '';
        var nVar = vals.single.variety ? vals.single.variety.text : '';
        var nBr = vals.single.branchNo ? vals.single.branchNo.text : '';
        baseRowKey = [nSow, nTag, nVar, nBr].join('|');
        if (!nSow && !nTag && !nVar && !nBr) baseRowKey = 'row_' + r;
      } else {
        var pDate = vals.single.plantingDate ? (vals.single.plantingDate.date || vals.single.plantingDate.text) : '';
        var pLoc = vals.single.plantingLocation ? vals.single.plantingLocation.text : '';
        var pTag = vals.single.tag ? vals.single.tag.text : '';
        var pSr = vals.single.startRidge ? vals.single.startRidge.text : '';
        var pEr = vals.single.endRidge ? vals.single.endRidge.text : '';
        baseRowKey = [pDate, pLoc, pTag, pSr, pEr].join('|');
        if (!pDate && !pLoc && !pTag) baseRowKey = 'row_' + r;
      }

      keyCountMap[baseRowKey] = (keyCountMap[baseRowKey] || 0) + 1;
      var rowKey = keyCountMap[baseRowKey] > 1 ? (baseRowKey + '#' + keyCountMap[baseRowKey]) : baseRowKey;
      var rkHash = hashStr(rowKey).slice(0, 12);

      var prevEntry = prevImportedRowKeys[rowKey] || null;
      var diffStatus = 'new';
      if (prevEntry) {
        diffStatus = (prevEntry.rowHash === rowHash) ? 'unchanged' : 'changed';
      }

      var extraFields = {};
      var extraMemoLines = [];
      vals.multi.other.forEach(function (item) {
        extraFields[item.header] = item.display;
        extraMemoLines.push(item.header + ': ' + item.display);
      });

      var generatedRecords = [];
      var warnings = [];
      var fieldMatched = true;
      var displaySummary = '';

      if (targetType === 'cultivation') {
        var fieldNameStr = vals.single.fieldName ? vals.single.fieldName.text : '';
        var cropStr = (vals.single.cropName ? vals.single.cropName.text : '') || defaultCrop;
        var varietyStr = vals.single.variety ? vals.single.variety.text : '';
        var matchedField = resolveFieldFromLookup(fieldNameStr, fieldLookup);
        if (fieldNameStr && !matchedField) {
          fieldMatched = false;
          warnings.push('圃場未登録');
        }
        if (!fieldNameStr) warnings.push('圃場名なし');

        var commonMemoParts = [];
        if (varietyStr) commonMemoParts.push('品種: ' + varietyStr);
        if (extraMemoLines.length) commonMemoParts = commonMemoParts.concat(extraMemoLines);
        var commonMemo = commonMemoParts.join(' / ');

        var pushCultWork = function (evKey, colIdx, workName, dateVal, extraNote) {
          if (!dateVal) return;
          var memoCombined = [extraNote, commonMemo].filter(Boolean).join(' / ');
          generatedRecords.push({
            targetTable: 'field_records',
            legacyId: 'imp_cult_' + wbShort + '_' + rkHash + '_' + evKey + '_' + colIdx,
            rowKey: rowKey,
            rowHash: rowHash,
            rowIndex: r,
            summary: (fieldNameStr || '(圃場なし)') + ' / ' + workName + ' (' + dateVal + ')',
            rowData: {
              field_id: matchedField ? matchedField.id : null,
              field_legacy_id: matchedField ? matchedField.legacyId : null,
              field_name: matchedField ? matchedField.name : fieldNameStr,
              work_date: dateVal,
              work_name: workName,
              crop_name: cropStr,
              worker_count: 1,
              progress: '完了',
              payload: {
                data: {
                  workName: workName,
                  workDate: dateVal,
                  crop: cropStr,
                  variety: varietyStr,
                  memo: memoCombined,
                  extraFields: extraFields,
                  progressStatus: '完了',
                  importedFromSheet: true
                }
              }
            }
          });
        };

        if (vals.single.plantingDate && vals.single.plantingDate.date) {
          pushCultWork('plant', vals.single.plantingDate.colIndex, '定植', vals.single.plantingDate.date, '');
        }
        vals.multi.pestDates.forEach(function (ev, idx) {
          if (ev.date) pushCultWork('pest', ev.colIndex, ev.header || ('防除' + (idx + 1)), ev.date, '');
        });
        vals.multi.cultivationDates.forEach(function (ev, idx) {
          if (ev.date) pushCultWork('cult', ev.colIndex, ev.header || ('中耕' + (idx + 1)), ev.date, '');
        });
        vals.multi.harvestDate.forEach(function (ev, idx) {
          if (ev.date) pushCultWork('harv', ev.colIndex, ev.header || ('収穫' + (idx + 1)), ev.date, '');
        });
        if (otherAsWorkRecord) {
          vals.multi.other.forEach(function (ev) {
            if (ev.date) pushCultWork('oth', ev.colIndex, ev.header, ev.date, '');
          });
        }
        // 日付が1件も無い場合でも、定植日等が無いメモ行はスキップ警告を出す
        if (!generatedRecords.length) {
          warnings.push('有効な日付列なし');
        }
        displaySummary = (fieldNameStr || '(圃場なし)') + (varietyStr ? ' [' + varietyStr + ']' : '') + ' → ' + generatedRecords.length + '件の作業記録';
      } else if (targetType === 'nursery') {
        var sowDate = vals.single.sowingDate ? vals.single.sowingDate.date : '';
        var tagStr = vals.single.tag ? vals.single.tag.text : '';
        var nVarStr = vals.single.variety ? vals.single.variety.text : '';
        var brStr = vals.single.branchNo ? vals.single.branchNo.text : '';
        var secStr = vals.single.sectionName ? vals.single.sectionName.text : '';
        var dirStr = vals.single.direction ? vals.single.direction.text : '';
        var nCropStr = (vals.single.cropName ? vals.single.cropName.text : '') || defaultCrop;
        var traysNum = vals.single.trays ? vals.single.trays.number : null;
        var drenchList = vals.multi.drenchDates.filter(function (x) { return !!x.date; }).map(function (x) {
          return { label: x.header, date: x.date };
        });

        if (!sowDate) warnings.push('播種日なし');
        if (!tagStr && !nCropStr && !nVarStr) warnings.push('タグ/品種なし');

        var nurNoteParts = [];
        if (brStr) nurNoteParts.push('枝番:' + brStr);
        if (drenchList.length) {
          nurNoteParts.push('潅注:' + drenchList.map(function (d) { return d.label + '(' + d.date + ')'; }).join(', '));
        }
        if (extraMemoLines.length) nurNoteParts = nurNoteParts.concat(extraMemoLines);

        if (sowDate || tagStr || nVarStr) {
          generatedRecords.push({
            targetTable: 'sowing_records',
            legacyId: 'imp_nur_' + wbShort + '_' + rkHash,
            rowKey: rowKey,
            rowHash: rowHash,
            rowIndex: r,
            summary: (sowDate || '(日付なし)') + ' / ' + (tagStr || nVarStr || nCropStr || '育苗') + (brStr ? ' 枝' + brStr : ''),
            rowData: {
              sowing_date: sowDate || null,
              tag: tagStr,
              crop_name: nCropStr,
              variety_name: nVarStr,
              section_name: secStr,
              direction: dirStr,
              tray_count: traysNum != null ? traysNum : 0,
              hole_count: null,
              plan_id: '',
              note: nurNoteParts.join(' / '),
              payload: {
                branchNo: brStr,
                drenchDates: drenchList,
                extraFields: extraFields,
                importedFromSheet: true
              }
            }
          });
        }

        if (includeNurseryDrenchWork && drenchList.length) {
          var matchedSec = resolveFieldFromLookup(secStr, fieldLookup);
          vals.multi.drenchDates.forEach(function (ev, idx) {
            if (!ev.date) return;
            var wName = ev.header || ('潅注' + (idx + 1));
            generatedRecords.push({
              targetTable: 'field_records',
              legacyId: 'imp_nurdrench_' + wbShort + '_' + rkHash + '_' + ev.colIndex,
              rowKey: rowKey,
              rowHash: rowHash,
              rowIndex: r,
              summary: (secStr || '育苗') + ' / ' + wName + ' (' + ev.date + ')',
              rowData: {
                field_id: matchedSec ? matchedSec.id : null,
                field_legacy_id: matchedSec ? matchedSec.legacyId : null,
                field_name: matchedSec ? matchedSec.name : (secStr || '育苗区画'),
                work_date: ev.date,
                work_name: wName,
                crop_name: nCropStr,
                worker_count: 1,
                progress: '完了',
                payload: {
                  data: {
                    workName: wName,
                    workDate: ev.date,
                    crop: nCropStr,
                    variety: nVarStr,
                    tag: tagStr,
                    branchNo: brStr,
                    direction: dirStr,
                    memo: nurNoteParts.join(' / '),
                    extraFields: extraFields,
                    progressStatus: '完了',
                    importedFromSheet: true
                  }
                }
              }
            });
          });
        }
        displaySummary = (sowDate || '-') + ' ' + (tagStr || '') + ' ' + (nVarStr || '') + (brStr ? ' [枝:' + brStr + ']' : '') + ' → ' + generatedRecords.length + '件';
      } else {
        // planting (定植記録)
        var pCrop = (vals.single.cropName ? vals.single.cropName.text : '') || defaultCrop;
        var pTagStr = vals.single.tag ? vals.single.tag.text : '';
        var pSowDate = vals.single.sowingDate ? (vals.single.sowingDate.date || vals.single.sowingDate.text) : '';
        var pVar = vals.single.variety ? vals.single.variety.text : '';
        var pNurLoc = vals.single.nurseryLocation ? vals.single.nurseryLocation.text : '';
        var pPlantDate = vals.single.plantingDate ? vals.single.plantingDate.date : '';
        var pPlantLoc = vals.single.plantingLocation ? vals.single.plantingLocation.text : '';
        var pDir = vals.single.direction ? vals.single.direction.text : '';
        var pStartRidge = vals.single.startRidge ? vals.single.startRidge.text : '';
        var pEndRidge = vals.single.endRidge ? vals.single.endRidge.text : '';
        var pTrays = vals.single.trays ? vals.single.trays.number : null;

        var pMatchedField = resolveFieldFromLookup(pPlantLoc, fieldLookup);
        if (pPlantLoc && !pMatchedField) {
          fieldMatched = false;
          warnings.push('圃場未登録');
        }
        if (!pPlantDate) warnings.push('定植日なし');
        if (!pPlantLoc) warnings.push('定植場所なし');

        var pNoteParts = [];
        if (pTagStr) pNoteParts.push('タグ:' + pTagStr);
        if (pVar) pNoteParts.push('品種:' + pVar);
        if (pSowDate) pNoteParts.push('苗播種日:' + pSowDate);
        if (pNurLoc) pNoteParts.push('苗場所:' + pNurLoc);
        if (pDir) pNoteParts.push('方向:' + pDir);
        if (pStartRidge || pEndRidge) pNoteParts.push('畝:' + (pStartRidge || '?') + '〜' + (pEndRidge || '?'));
        if (pTrays != null) pNoteParts.push('枚数:' + pTrays);
        if (extraMemoLines.length) pNoteParts = pNoteParts.concat(extraMemoLines);

        if (pPlantDate || pPlantLoc) {
          generatedRecords.push({
            targetTable: 'field_records',
            legacyId: 'imp_plant_' + wbShort + '_' + rkHash,
            rowKey: rowKey,
            rowHash: rowHash,
            rowIndex: r,
            summary: (pPlantLoc || '(場所なし)') + ' / 定植 ' + (pPlantDate || '(日付なし)') + ' ' + (pVar || pCrop || ''),
            rowData: {
              field_id: pMatchedField ? pMatchedField.id : null,
              field_legacy_id: pMatchedField ? pMatchedField.legacyId : null,
              field_name: pMatchedField ? pMatchedField.name : pPlantLoc,
              work_date: pPlantDate || null,
              work_name: '定植',
              crop_name: pCrop,
              worker_count: 1,
              progress: '完了',
              payload: {
                data: {
                  workName: '定植',
                  workDate: pPlantDate || '',
                  crop: pCrop,
                  variety: pVar,
                  tag: pTagStr,
                  seedlingSowingDate: pSowDate,
                  nurseryLocation: pNurLoc,
                  direction: pDir,
                  startRidge: pStartRidge,
                  endRidge: pEndRidge,
                  trays: pTrays,
                  plantingRecord: {
                    tag: pTagStr,
                    variety: pVar,
                    cropName: pCrop,
                    plantingDate: pPlantDate || '',
                    trays: pTrays != null ? pTrays : '',
                    note: pNoteParts.join(' / ')
                  },
                  memo: pNoteParts.join(' / '),
                  extraFields: extraFields,
                  progressStatus: '完了',
                  importedFromSheet: true
                }
              }
            }
          });
        }
        displaySummary = (pPlantLoc || '-') + ' (' + (pPlantDate || '-') + ') ' + (pCrop || '') + ' ' + (pVar || '') + (pStartRidge || pEndRidge ? ' 畝' + pStartRidge + '〜' + pEndRidge : '');
      }

      previewRows.push({
        rowIndex: r,
        rowKey: rowKey,
        rowHash: rowHash,
        diffStatus: diffStatus,
        selected: diffStatus !== 'unchanged' && generatedRecords.length > 0,
        fieldMatched: fieldMatched,
        warnings: warnings,
        displaySummary: displaySummary,
        records: generatedRecords,
        rawCells: row
      });
    }

    var stats = { totalRows: previewRows.length, newRows: 0, changedRows: 0, unchangedRows: 0, unmatchedFields: 0 };
    previewRows.forEach(function (pr) {
      if (pr.diffStatus === 'new') stats.newRows++;
      else if (pr.diffStatus === 'changed') stats.changedRows++;
      else stats.unchangedRows++;
      if (!pr.fieldMatched) stats.unmatchedFields++;
    });

    return { previewRows: previewRows, stats: stats };
  }

  // =========================================================================
  // ブラウザ UI & ステート管理
  // =========================================================================

  var state = {
    mainTab: 'wizard', // 'wizard' | 'workbooks' | 'batches'
    step: 1,           // 1 | 2 | 3 | 4
    loading: false,
    statusMsg: null,   // { type: 'info' | 'error' | 'success', text: string }

    sourceType: '',    // 'file' | 'gsheet'
    sourceUrl: '',
    spreadsheetId: '',
    fileName: '',
    sheets: [],        // [{ name, matrix, rowCount, colCount }]
    selectedSheetName: '',

    targetType: 'cultivation',
    headerRowIndex: 0,
    headers: [],
    dataRows: [],
    columnMapping: {}, // colIndex -> { selected, fieldKey }
    defaultYear: String(new Date().getFullYear()),
    defaultCrop: '',
    otherAsWorkRecord: true,
    includeNurseryDrenchWork: true,

    duplicateMode: 'diff_add', // 'diff_add' | 'overwrite' | 'force_add'
    saveWorkbookSnapshot: true,
    showOnlyDiffRows: false,

    fields: [],
    workbooks: [],
    batches: [],
    matchedWorkbook: null, // サーバー保存済みシート（data全体）
    previewRows: [],
    diffStats: { totalRows: 0, newRows: 0, changedRows: 0, unchangedRows: 0, unmatchedFields: 0 },
    reloadTargetWorkbook: null,
    expandedBatchIds: {}
  };

  function getActorName() {
    try {
      if (typeof global.currentUser === 'string' && global.currentUser.trim()) return global.currentUser.trim();
      var u = localStorage.getItem('userName') || localStorage.getItem('loginName') || localStorage.getItem('loginId') || '';
      return String(u).trim() || 'ユーザー';
    } catch (e) {
      return 'ユーザー';
    }
  }

  function ensureXlsxLoaded() {
    if (global.XLSX && typeof global.XLSX.read === 'function') {
      return Promise.resolve(global.XLSX);
    }
    if (xlsxLoadPromise_) return xlsxLoadPromise_;
    xlsxLoadPromise_ = new Promise(function (resolve, reject) {
      var tryIdx = 0;
      function loadNext() {
        if (global.XLSX && typeof global.XLSX.read === 'function') {
          resolve(global.XLSX);
          return;
        }
        if (tryIdx >= XLSX_CDN_URLS.length) {
          xlsxLoadPromise_ = null;
          reject(new Error('Excel 解析ライブラリ (SheetJS) の読込に失敗しました。通信状態を確認するか CSV 形式でお試しください。'));
          return;
        }
        var sc = document.createElement('script');
        sc.src = XLSX_CDN_URLS[tryIdx++];
        sc.async = true;
        sc.onload = function () {
          if (global.XLSX && typeof global.XLSX.read === 'function') resolve(global.XLSX);
          else loadNext();
        };
        sc.onerror = loadNext;
        document.head.appendChild(sc);
      }
      loadNext();
    });
    return xlsxLoadPromise_;
  }

  function base64ToUint8Array(b64) {
    var bin = atob(String(b64 || ''));
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  async function parseFileToSheets(file) {
    var name = String(file.name || 'sheet');
    var lower = name.toLowerCase();
    var buf = await file.arrayBuffer();
    if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
      var text = decodeCsvArrayBuffer(buf);
      if (lower.endsWith('.tsv')) text = text.replace(/\t/g, ',');
      var mat = normalizeMatrix(parseCsvText(text));
      var baseName = name.replace(/\.(csv|tsv)$/i, '') || 'CSV';
      return [{
        name: baseName,
        matrix: mat,
        rowCount: mat.length,
        colCount: mat[0] ? mat[0].length : 0
      }];
    }
    var XLSX = await ensureXlsxLoaded();
    var wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: true });
    return (wb.SheetNames || []).map(function (sName) {
      var ws = wb.Sheets[sName];
      var raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
      var mat = normalizeMatrix(raw);
      return {
        name: sName,
        matrix: mat,
        rowCount: mat.length,
        colCount: mat[0] ? mat[0].length : 0
      };
    });
  }

  async function parseXlsxBase64ToSheets(b64) {
    var XLSX = await ensureXlsxLoaded();
    var bytes = base64ToUint8Array(b64);
    var wb = XLSX.read(bytes, { type: 'array', cellDates: false, raw: true });
    return (wb.SheetNames || []).map(function (sName) {
      var ws = wb.Sheets[sName];
      var raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
      var mat = normalizeMatrix(raw);
      return {
        name: sName,
        matrix: mat,
        rowCount: mat.length,
        colCount: mat[0] ? mat[0].length : 0
      };
    });
  }

  function buildCurrentSourceKey(sheetName) {
    var sn = String(sheetName || '').trim();
    if (state.sourceType === 'gsheet' && state.spreadsheetId) {
      return 'gsheet:' + state.spreadsheetId + '::' + sn;
    }
    var fn = normText(state.fileName || '').toLowerCase();
    return 'file:' + fn + '::' + sn;
  }

  async function refreshMasterLists() {
    if (typeof global.callGAS !== 'function') return;
    try {
      var results = await Promise.all([
        global.callGAS('sheetImport_getFields', {}).catch(function () { return null; }),
        global.callGAS('sheetImport_listWorkbooks', {}).catch(function () { return null; }),
        global.callGAS('sheetImport_listBatches', {}).catch(function () { return null; })
      ]);
      if (results[0] && Array.isArray(results[0].fields)) state.fields = results[0].fields;
      if (results[1] && Array.isArray(results[1].workbooks)) state.workbooks = results[1].workbooks;
      if (results[2] && Array.isArray(results[2].batches)) state.batches = results[2].batches;
    } catch (e) {}
  }

  async function applySheetSelection(sheetName, overrideSavedWb) {
    var sheet = state.sheets.find(function (s) { return s.name === sheetName; });
    if (!sheet) return;
    state.selectedSheetName = sheet.name;
    var sKey = buildCurrentSourceKey(sheet.name);
    var savedWb = overrideSavedWb || null;

    if (!savedWb && typeof global.callGAS === 'function') {
      try {
        var res = await global.callGAS('sheetImport_getWorkbook', { sourceKey: sKey });
        if (res && res.workbook) savedWb = res.workbook;
      } catch (e) {}
    }
    state.matchedWorkbook = savedWb;

    if (savedWb && savedWb.targetType && TARGET_SCHEMAS[savedWb.targetType]) {
      state.targetType = savedWb.targetType;
      state.headerRowIndex = Number(savedWb.headerRowIndex) || 0;
      if (savedWb.defaultYear) state.defaultYear = String(savedWb.defaultYear);
      if (savedWb.defaultCrop != null) state.defaultCrop = String(savedWb.defaultCrop);
    } else {
      state.headerRowIndex = autoDetectHeaderRow(sheet.matrix);
    }

    var parsed = buildHeadersAndDataRows(sheet.matrix, state.headerRowIndex);
    state.headers = parsed.headers;
    state.dataRows = parsed.dataRows;

    if (!savedWb) {
      state.targetType = autoDetectTargetType(sheet.name, state.headers);
      state.columnMapping = autoMapColumns(state.headers, state.targetType);
    } else if (savedWb.columnMapping && Object.keys(savedWb.columnMapping).length) {
      var restored = {};
      var savedHeaders = Array.isArray(savedWb.headers) ? savedWb.headers : [];
      for (var c = 0; c < state.headers.length; c++) {
        var curH = state.headers[c];
        if (savedHeaders[c] === curH && savedWb.columnMapping[c]) {
          restored[c] = Object.assign({}, savedWb.columnMapping[c]);
        } else {
          var prevIdx = savedHeaders.indexOf(curH);
          if (prevIdx >= 0 && savedWb.columnMapping[prevIdx]) {
            restored[c] = Object.assign({}, savedWb.columnMapping[prevIdx]);
          } else {
            restored[c] = { selected: false, fieldKey: 'other' };
          }
        }
      }
      state.columnMapping = restored;
    } else {
      state.columnMapping = autoMapColumns(state.headers, state.targetType);
    }
  }

  function rebuildPreview() {
    var wbId = (state.matchedWorkbook && state.matchedWorkbook.workbookId)
      ? state.matchedWorkbook.workbookId
      : ('siwb_' + hashStr(buildCurrentSourceKey(state.selectedSheetName)).slice(2, 14));
    var res = computeDiffAndBuildRecords({
      headers: state.headers,
      dataRows: state.dataRows,
      targetType: state.targetType,
      columnMapping: state.columnMapping,
      workbookId: wbId,
      defaultYear: state.defaultYear,
      defaultCrop: state.defaultCrop,
      otherAsWorkRecord: state.otherAsWorkRecord,
      includeNurseryDrenchWork: state.includeNurseryDrenchWork,
      prevImportedRowKeys: (state.matchedWorkbook && state.matchedWorkbook.importedRowKeys) || {},
      fields: state.fields
    });
    state.previewRows = res.previewRows;
    state.diffStats = res.stats;
  }

  async function handleFilesInput(fileList) {
    var file = fileList && fileList[0];
    if (!file) return;
    state.loading = true;
    state.statusMsg = { type: 'info', text: 'ファイルを解析しています…' };
    render();
    try {
      var sheets = await parseFileToSheets(file);
      if (!sheets.length) {
        throw new Error('有効なシートまたはデータ行が見つかりませんでした。');
      }
      state.sourceType = 'file';
      state.sourceUrl = '';
      state.spreadsheetId = '';
      state.fileName = file.name;
      state.sheets = sheets;
      state.statusMsg = null;

      var reloadWb = state.reloadTargetWorkbook;
      state.reloadTargetWorkbook = null;
      if (reloadWb) {
        var targetSheet = sheets.find(function (s) { return s.name === reloadWb.sheetName; }) || sheets[0];
        await applySheetSelection(targetSheet.name, reloadWb);
        rebuildPreview();
        state.step = 4;
        state.statusMsg = {
          type: 'success',
          text: '前回のシート「' + targetSheet.name + '」の設定を復元し、差分を比較しました。'
        };
      } else {
        await applySheetSelection(sheets[0].name, null);
        state.step = 2;
      }
    } catch (err) {
      state.reloadTargetWorkbook = null;
      state.statusMsg = { type: 'error', text: (err && err.message) || String(err) };
    } finally {
      state.loading = false;
      render();
    }
  }

  async function handleGoogleUrlLoad(urlInput, overrideWb) {
    var url = String(urlInput || '').trim();
    if (!url) {
      state.statusMsg = { type: 'error', text: 'Google スプレッドシートの URL を入力してください。' };
      render();
      return;
    }
    state.loading = true;
    state.statusMsg = { type: 'info', text: 'Google スプレッドシートを読み込んでいます…' };
    render();
    try {
      var res = await global.callGAS('sheetImport_fetchGoogleSheet', { spreadsheetUrl: url });
      if (!res || !res.contentBase64) {
        throw new Error('スプレッドシートデータを取得できませんでした。');
      }
      var sheets = await parseXlsxBase64ToSheets(res.contentBase64);
      if (!sheets.length) {
        throw new Error('読み込めるシートが見つかりませんでした。');
      }
      state.sourceType = 'gsheet';
      state.sourceUrl = url;
      state.spreadsheetId = res.spreadsheetId || '';
      state.fileName = res.fileName || 'Googleスプレッドシート.xlsx';
      state.sheets = sheets;
      state.statusMsg = null;

      var reloadWb = overrideWb || state.reloadTargetWorkbook;
      state.reloadTargetWorkbook = null;
      if (reloadWb) {
        var targetSheet = sheets.find(function (s) { return s.name === reloadWb.sheetName; }) || sheets[0];
        await applySheetSelection(targetSheet.name, reloadWb);
        rebuildPreview();
        state.mainTab = 'wizard';
        state.step = 4;
        state.statusMsg = {
          type: 'success',
          text: 'Google スプレッドシートから再取得し、前回との差分を検出しました。'
        };
      } else {
        await applySheetSelection(sheets[0].name, null);
        state.step = 2;
      }
    } catch (err) {
      state.reloadTargetWorkbook = null;
      var msg = (err && err.message) || String(err);
      if (/404|Failed to fetch|Edge Function/i.test(msg)) {
        msg += '（Google スプレッドシート直接読込用の Edge Function が未デプロイ、または非公開シートの可能性があります。スプレッドシートで「ファイル → ダウンロード → Excel (.xlsx)」を選び、上のファイル選択から読み込むこともできます）';
      }
      state.statusMsg = { type: 'error', text: msg };
    } finally {
      state.loading = false;
      render();
    }
  }

  async function executeImport() {
    var selectedRows = state.previewRows.filter(function (pr) { return pr.selected && pr.records.length > 0; });
    if (!selectedRows.length && !state.saveWorkbookSnapshot) {
      state.statusMsg = { type: 'error', text: '取り込む行が選択されていません。' };
      render();
      return;
    }
    var recordsToSend = [];
    selectedRows.forEach(function (pr) {
      pr.records.forEach(function (rec) { recordsToSend.push(rec); });
    });

    var sKey = buildCurrentSourceKey(state.selectedSheetName);
    var workbookId = (state.matchedWorkbook && state.matchedWorkbook.workbookId)
      ? state.matchedWorkbook.workbookId
      : ('siwb_' + hashStr(sKey).slice(2, 14));
    var userName = getActorName();

    var workbookPayload = state.saveWorkbookSnapshot ? {
      workbookId: workbookId,
      name: state.selectedSheetName || state.fileName || 'スプレッドシート',
      sourceType: state.sourceType,
      sourceUrl: state.sourceUrl,
      spreadsheetId: state.spreadsheetId,
      fileName: state.fileName,
      sheetName: state.selectedSheetName,
      sourceKey: sKey,
      targetType: state.targetType,
      headerRowIndex: state.headerRowIndex,
      defaultYear: state.defaultYear,
      defaultCrop: state.defaultCrop,
      headers: state.headers,
      columnMapping: state.columnMapping,
      rows: state.dataRows,
      importedRowKeys: (state.matchedWorkbook && state.matchedWorkbook.importedRowKeys) || {}
    } : null;

    state.loading = true;
    state.statusMsg = { type: 'info', text: 'データベースへ保存しています（' + recordsToSend.length + '件）…' };
    render();

    try {
      var res = await global.callGAS('sheetImport_execute', {
        userName: userName,
        targetType: state.targetType,
        duplicateMode: state.duplicateMode,
        workbookSummary: {
          workbookId: workbookId,
          name: state.selectedSheetName,
          sourceType: state.sourceType,
          sourceUrl: state.sourceUrl,
          spreadsheetId: state.spreadsheetId,
          fileName: state.fileName,
          sheetName: state.selectedSheetName,
          sourceKey: sKey
        },
        saveWorkbookSnapshot: !!state.saveWorkbookSnapshot,
        workbookPayload: workbookPayload,
        records: recordsToSend
      });
      await refreshMasterLists();
      var wbRes = await global.callGAS('sheetImport_getWorkbook', { workbookId: workbookId }).catch(function () { return null; });
      if (wbRes && wbRes.workbook) {
        state.matchedWorkbook = wbRes.workbook;
      }
      rebuildPreview();
      state.statusMsg = {
        type: 'success',
        text: '取込が完了しました！ 追加: ' + (res.insertedCount || 0) + '件 ／ 更新: ' + (res.updatedCount || 0) + '件 ／ スキップ: ' + (res.skippedCount || 0) + '件' +
          (state.saveWorkbookSnapshot ? '（シート丸ごと保存済み）' : '')
      };
    } catch (err) {
      state.statusMsg = { type: 'error', text: '保存エラー: ' + ((err && err.message) || String(err)) };
    } finally {
      state.loading = false;
      render();
    }
  }

  // =========================================================================
  // DOM 生成 & レンダリング
  // =========================================================================

  function ensureModalMounted() {
    if (document.getElementById('sheetImporterModal')) return;
    var modal = document.createElement('div');
    modal.id = 'sheetImporterModal';
    modal.innerHTML = [
      '<div class="si-dialog" onclick="event.stopPropagation()">',
      '  <div class="si-header">',
      '    <h3 class="si-header-title">📊 スプレッドシート取込</h3>',
      '    <button type="button" class="si-close-btn" id="siCloseBtn">閉じる ×</button>',
      '  </div>',
      '  <div class="si-main-tabs" id="siMainTabs"></div>',
      '  <div class="si-body" id="siBody"></div>',
      '</div>',
      '<input type="file" id="siHiddenFileInput" accept=".xlsx,.xls,.csv,.tsv" style="display:none;">'
    ].join('');
    modal.addEventListener('click', function () {
      if (!state.loading) closeSheetImporterModal();
    });
    document.body.appendChild(modal);

    document.getElementById('siCloseBtn').addEventListener('click', closeSheetImporterModal);
    document.getElementById('siHiddenFileInput').addEventListener('change', function (e) {
      if (e.target.files && e.target.files.length) {
        handleFilesInput(e.target.files);
      }
      e.target.value = '';
    });

    if (!document.getElementById('sheetViewerSubModal')) {
      var viewer = document.createElement('div');
      viewer.id = 'sheetViewerSubModal';
      viewer.innerHTML = [
        '<div class="si-dialog" style="max-width:960px; height:86vh;" onclick="event.stopPropagation()">',
        '  <div class="si-header">',
        '    <h3 class="si-header-title" id="siViewerTitle">👀 保存済みシート</h3>',
        '    <button type="button" class="si-close-btn" id="siViewerCloseBtn">閉じる ×</button>',
        '  </div>',
        '  <div class="si-body" id="siViewerBody"></div>',
        '</div>'
      ].join('');
      viewer.addEventListener('click', closeSheetViewer);
      document.body.appendChild(viewer);
      document.getElementById('siViewerCloseBtn').addEventListener('click', closeSheetViewer);
    }
  }

  function closeSheetViewer() {
    var el = document.getElementById('sheetViewerSubModal');
    if (el) el.classList.remove('is-open');
  }

  async function openSavedSheetViewer(workbookId) {
    var el = document.getElementById('sheetViewerSubModal');
    var titleEl = document.getElementById('siViewerTitle');
    var bodyEl = document.getElementById('siViewerBody');
    if (!el || !bodyEl) return;
    titleEl.textContent = '👀 シートを読み込んでいます…';
    bodyEl.innerHTML = '<div class="si-status-msg is-info">読込中…</div>';
    el.classList.add('is-open');
    try {
      var res = await global.callGAS('sheetImport_getWorkbook', { workbookId: workbookId });
      var wb = res && res.workbook;
      if (!wb) {
        bodyEl.innerHTML = '<div class="si-status-msg is-error">保存済みシートが見つかりませんでした。</div>';
        return;
      }
      titleEl.textContent = '👀 ' + (wb.sheetName || wb.name || '保存済みシート') + '（' + (wb.rows ? wb.rows.length : 0) + '行）';
      var headers = Array.isArray(wb.headers) ? wb.headers : [];
      var rows = Array.isArray(wb.rows) ? wb.rows : [];
      var importedMap = (wb.importedRowKeys && typeof wb.importedRowKeys === 'object') ? wb.importedRowKeys : {};
      var importedCount = Object.keys(importedMap).length;

      bodyEl.innerHTML = [
        '<div class="si-card" style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">',
        '  <div style="font-size:12px; color:#475569;">取得元: <b>' + escHtml(wb.fileName || wb.sourceUrl || '-') + '</b> ／ 最終取込: <b>' + escHtml(wb.lastImportedAt || '-') + '</b> ／ 取込済キー: <b>' + importedCount + '</b></div>',
        '  <input type="search" id="siViewerSearch" class="si-input" placeholder="🔍 表内キーワード検索..." style="min-width:220px;">',
        '</div>',
        '<div class="si-table-wrap" style="max-height:62vh;" id="siViewerTableWrap"></div>'
      ].join('');

      var renderViewerTable = function (q) {
        var kw = normText(q || '').toLowerCase();
        var filtered = rows.map(function (r, idx) { return { idx: idx, r: r }; }).filter(function (item) {
          if (!kw) return true;
          return item.r.some(function (cell) { return normText(cell).toLowerCase().indexOf(kw) >= 0; });
        });
        var slice = filtered.slice(0, 300);
        var ths = '<th>#</th>' + headers.map(function (h) { return '<th>' + escHtml(h) + '</th>'; }).join('');
        var trs = slice.map(function (item) {
          return '<tr><td>' + (item.idx + 1) + '</td>' + headers.map(function (_, c) {
            return '<td>' + escHtml(item.r[c] != null ? String(item.r[c]) : '') + '</td>';
          }).join('') + '</tr>';
        }).join('');
        var note = filtered.length > 300 ? '<div style="padding:8px; font-size:11px; color:#64748b;">※ 先頭300件を表示中（全' + filtered.length + '件）</div>' : '';
        document.getElementById('siViewerTableWrap').innerHTML =
          '<table class="si-table"><thead><tr>' + ths + '</tr></thead><tbody>' + (trs || '<tr><td colspan="' + (headers.length + 1) + '" style="text-align:center;color:#94a3b8;">該当行がありません</td></tr>') + '</tbody></table>' + note;
      };
      renderViewerTable('');
      document.getElementById('siViewerSearch').addEventListener('input', function (e) {
        renderViewerTable(e.target.value);
      });
    } catch (err) {
      bodyEl.innerHTML = '<div class="si-status-msg is-error">' + escHtml((err && err.message) || String(err)) + '</div>';
    }
  }

  function renderMainTabs() {
    var tabsEl = document.getElementById('siMainTabs');
    if (!tabsEl) return;
    var activeBatches = state.batches.filter(function (b) { return b && b.status !== 'rolled_back'; }).length;
    var defs = [
      { id: 'wizard', label: '📥 インポート', badge: null },
      { id: 'workbooks', label: '📚 保存済みシート', badge: state.workbooks.length },
      { id: 'batches', label: '🕒 取込履歴・取消', badge: activeBatches }
    ];
    tabsEl.innerHTML = defs.map(function (t) {
      var act = state.mainTab === t.id ? ' is-active' : '';
      var badgeHtml = t.badge != null ? '<span class="si-tab-badge">' + t.badge + '</span>' : '';
      return '<button type="button" class="si-main-tab' + act + '" data-tab="' + t.id + '">' + t.label + badgeHtml + '</button>';
    }).join('');
    tabsEl.querySelectorAll('.si-main-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.loading) return;
        state.mainTab = btn.getAttribute('data-tab');
        state.statusMsg = null;
        if (state.mainTab === 'workbooks' || state.mainTab === 'batches') {
          refreshMasterLists().then(render);
        }
        render();
      });
    });
  }

  function renderStepper() {
    var steps = [
      { n: 1, label: '読込' },
      { n: 2, label: 'シート選択' },
      { n: 3, label: '列選択・割当' },
      { n: 4, label: '差分確認・保存' }
    ];
    return '<div class="si-stepper">' + steps.map(function (st) {
      var cls = 'si-step-pill';
      if (state.step === st.n) cls += ' is-active';
      else if (state.step > st.n) cls += ' is-done is-clickable';
      return '<button type="button" class="' + cls + '" data-goto-step="' + st.n + '">' +
        '<span class="si-step-num">' + (state.step > st.n ? '✓' : st.n) + '</span>' +
        '<span>' + st.label + '</span></button>';
    }).join('') + '</div>';
  }

  function renderWizardStep1() {
    return [
      '<div class="si-card">',
      '  <h4 class="si-card-title">📁 Excel / CSV ファイルから読み込む</h4>',
      '  <p class="si-subtext">.xlsx / .xls / .csv ファイルを選択またはドラッグ＆ドロップしてください。複数シート（タブ）が入ったブックもそのまま読み込めます。</p>',
      '  <div class="si-dropzone" id="siDropzone">',
      '    <div style="font-size:30px; margin-bottom:6px;">📄</div>',
      '    <div style="font-size:14px; font-weight:800; color:#1e40af; margin-bottom:4px;">クリックしてファイルを選択、またはここにドロップ</div>',
      '    <div style="font-size:11px; color:#64748b;">対応形式: .xlsx / .xls / .csv</div>',
      '  </div>',
      '</div>',
      '<div class="si-card">',
      '  <h4 class="si-card-title">🔗 Google スプレッドシートの URL から読み込む</h4>',
      '  <p class="si-subtext">共有設定を「リンクを知っている全員（閲覧者）」にしたスプレッドシートの URL を貼り付けると、全シート（タブ）を一覧で読み込みます。</p>',
      '  <div class="si-url-row">',
      '    <input type="url" id="siGoogleUrlInput" class="si-input" style="flex:1; min-width:220px;" value="' + escHtml(state.sourceUrl) + '" placeholder="https://docs.google.com/spreadsheets/d/...">',
      '    <button type="button" class="si-btn si-btn-primary" id="siLoadGoogleBtn"' + (state.loading ? ' disabled' : '') + '>URLから読み込む</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function renderWizardStep2() {
    var count = state.sheets.length;
    var sheetCards = state.sheets.map(function (s) {
      var sel = s.name === state.selectedSheetName ? ' is-selected' : '';
      var sKey = buildCurrentSourceKey(s.name);
      var hasSaved = state.workbooks.some(function (w) { return w.sourceKey === sKey; });
      var hIdx = autoDetectHeaderRow(s.matrix);
      var previewCols = (s.matrix[hIdx] || []).filter(function (v) { return String(v || '').trim() !== ''; }).slice(0, 6).join(' / ');
      return [
        '<button type="button" class="si-sheet-card' + sel + '" data-sheet-name="' + escHtml(s.name) + '">',
        '  <div class="si-sheet-card-name">' + escHtml(s.name) + (hasSaved ? ' <span class="si-badge si-badge-info">保存済あり</span>' : '') + '</div>',
        '  <div class="si-sheet-card-meta">約 ' + s.rowCount + ' 行 × ' + s.colCount + ' 列</div>',
        '  <div class="si-sheet-card-cols">' + escHtml(previewCols || '(先頭行が空です)') + '</div>',
        '</button>'
      ].join('');
    }).join('');

    var targetCards = ['cultivation', 'nursery', 'planting'].map(function (k) {
      var sc = TARGET_SCHEMAS[k];
      var sel = state.targetType === k ? ' is-selected' : '';
      return [
        '<button type="button" class="si-target-card' + sel + '" data-target-type="' + k + '">',
        '  <div class="si-target-title">' + sc.title + '</div>',
        '  <div class="si-target-desc">' + sc.desc + '</div>',
        '</button>'
      ].join('');
    }).join('');

    var curSheet = state.sheets.find(function (s) { return s.name === state.selectedSheetName; });
    var maxHRow = curSheet ? Math.min(15, Math.max(1, curSheet.matrix.length)) : 5;
    var hRowOpts = '';
    for (var i = 0; i < maxHRow; i++) {
      var preview = curSheet && curSheet.matrix[i] ? curSheet.matrix[i].filter(Boolean).slice(0, 4).join(' / ') : '';
      hRowOpts += '<option value="' + i + '"' + (state.headerRowIndex === i ? ' selected' : '') + '>' + (i + 1) + '行目（' + escHtml(preview.slice(0, 40) || '空行') + '）</option>';
    }

    return [
      '<div class="si-banner">',
      '  <span>✨ ' + count + '個のシートを見つけました！どのシートを読み込みますか？</span>',
      '  <span style="font-size:12px; font-weight:700;">取得元: ' + escHtml(state.fileName || 'Googleスプレッドシート') + '</span>',
      '</div>',
      state.matchedWorkbook ? '<div class="si-status-msg is-info">💾 前回保存された同一シートが見つかりました（最終取込: ' + escHtml(state.matchedWorkbook.lastImportedAt || '-') + '）。前回の列設定を自動復元しています。</div>' : '',
      '<div class="si-card">',
      '  <h4 class="si-card-title">1. 読み込むシートを選択</h4>',
      '  <div class="si-sheet-grid">' + sheetCards + '</div>',
      '</div>',
      '<div class="si-card">',
      '  <h4 class="si-card-title">2. データの種類を選択</h4>',
      '  <div class="si-target-grid">' + targetCards + '</div>',
      '  <div style="margin-top:12px; display:flex; align-items:center; gap:10px; flex-wrap:wrap;">',
      '    <label style="font-size:12px; font-weight:700; color:#475569;">見出し行（列名が入っている行）:</label>',
      '    <select id="siHeaderRowSelect" class="si-select">' + hRowOpts + '</select>',
      '  </div>',
      '</div>',
      '<div class="si-footer-nav">',
      '  <button type="button" class="si-btn" id="siBackTo1Btn">← ファイル/URLを選び直す</button>',
      '  <button type="button" class="si-btn si-btn-primary" id="siToStep3Btn">次へ：どの列を読み込むか選ぶ →</button>',
      '</div>'
    ].join('');
  }

  function renderWizardStep3() {
    var schema = TARGET_SCHEMAS[state.targetType] || TARGET_SCHEMAS.cultivation;
    var selectedCount = getSelectedColumns(state.headers, state.columnMapping).length;

    var chipsHtml = schema.fields.map(function (fd) {
      var assignedCols = [];
      for (var c = 0; c < state.headers.length; c++) {
        var m = state.columnMapping[c];
        if (m && m.selected && m.fieldKey === fd.key) {
          assignedCols.push(state.headers[c]);
        }
      }
      var cls = 'si-chip';
      if (assignedCols.length > 0) cls += fd.multi ? ' is-multi' : ' is-assigned';
      var cntTxt = assignedCols.length ? (' : ' + assignedCols.join(', ')) : '（未選択）';
      return '<span class="' + cls + '">' + escHtml(fd.label) + escHtml(cntTxt) + '</span>';
    }).join('');

    var colRowsHtml = state.headers.map(function (h, c) {
      var m = state.columnMapping[c] || { selected: false, fieldKey: 'other' };
      var samples = [];
      for (var r = 0; r < state.dataRows.length && samples.length < 3; r++) {
        var v = state.dataRows[r][c];
        if (v != null && String(v).trim() !== '') {
          var fType = (schema.fields.find(function (f) { return f.key === m.fieldKey; }) || {}).type || 'any';
          samples.push(formatCellForDisplay(v, fType, state.defaultYear));
        }
      }
      var optHtml = schema.fields.map(function (fd) {
        return '<option value="' + fd.key + '"' + (m.fieldKey === fd.key ? ' selected' : '') + '>' + escHtml(fd.label) + '</option>';
      }).join('');
      return [
        '<div class="si-col-row' + (m.selected ? ' is-checked' : '') + '">',
        '  <input type="checkbox" class="si-col-chk" data-col-idx="' + c + '"' + (m.selected ? ' checked' : '') + ' style="width:18px;height:18px;cursor:pointer;">',
        '  <div class="si-col-name">' + escHtml(h) + '</div>',
        '  <div class="si-col-samples" title="' + escHtml(samples.join(' / ')) + '">例: ' + escHtml(samples.join(' / ') || '(空)') + '</div>',
        '  <select class="si-select si-col-map-sel" data-col-idx="' + c + '"' + (m.selected ? '' : ' disabled') + '>' + optHtml + '</select>',
        '</div>'
      ].join('');
    }).join('');

    return [
      '<div class="si-banner">',
      '  <span>📋 どの列を読み込みますか？（チェックで複数選択できます）</span>',
      '  <span style="font-size:12px;">選択中: <b>' + selectedCount + ' / ' + state.headers.length + ' 列</b>（' + schema.title + '）</span>',
      '</div>',
      '<div class="si-card">',
      '  <div class="si-col-toolbar">',
      '    <div style="display:flex; gap:6px; flex-wrap:wrap;">',
      '      <button type="button" class="si-btn si-btn-sm" id="siColSelectAllBtn">✅ すべて選択</button>',
      '      <button type="button" class="si-btn si-btn-sm" id="siColAutoBtn">✨ 自動判定列のみ</button>',
      '      <button type="button" class="si-btn si-btn-sm" id="siColClearBtn">⬜ 全解除</button>',
      '    </div>',
      '    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">',
      '      <label style="font-size:12px; font-weight:700;">年省略時の補完年:</label>',
      '      <input type="number" id="siDefaultYearInput" class="si-input" style="width:86px; padding:5px 8px;" value="' + escHtml(state.defaultYear) + '">',
      '      <label style="font-size:12px; font-weight:700;">既定作物名:</label>',
      '      <input type="text" id="siDefaultCropInput" class="si-input" style="width:130px; padding:5px 8px;" placeholder="例: キャベツ" value="' + escHtml(state.defaultCrop) + '">',
      '    </div>',
      '  </div>',
      '  <div class="si-chip-bar">' + chipsHtml + '</div>',
      '  <div class="si-col-list">' + colRowsHtml + '</div>',
      '</div>',
      '<div class="si-footer-nav">',
      '  <button type="button" class="si-btn" id="siBackTo2Btn">← シート選択に戻る</button>',
      '  <button type="button" class="si-btn si-btn-primary" id="siToStep4Btn">次へ：差分を確認する →</button>',
      '</div>'
    ].join('');
  }

  function renderWizardStep4() {
    var st = state.diffStats;
    var rowsToShow = state.showOnlyDiffRows
      ? state.previewRows.filter(function (pr) { return pr.diffStatus !== 'unchanged'; })
      : state.previewRows;
    var selectedRowCount = state.previewRows.filter(function (pr) { return pr.selected && pr.records.length > 0; }).length;
    var selectedRecCount = 0;
    state.previewRows.forEach(function (pr) { if (pr.selected) selectedRecCount += pr.records.length; });

    var tableRowsHtml = rowsToShow.slice(0, 250).map(function (pr) {
      var badge = pr.diffStatus === 'new'
        ? '<span class="si-badge si-badge-new">🆕 新規</span>'
        : (pr.diffStatus === 'changed'
          ? '<span class="si-badge si-badge-changed">✏️ 変更/追記</span>'
          : '<span class="si-badge si-badge-unchanged">⏭️ 変更なし</span>');
      var warnHtml = pr.warnings.map(function (w) {
        return ' <span class="si-badge si-badge-warn">' + escHtml(w) + '</span>';
      }).join('');
      return [
        '<tr>',
        '  <td><input type="checkbox" class="si-row-chk" data-row-idx="' + pr.rowIndex + '"' + (pr.selected ? ' checked' : '') + ' style="width:16px;height:16px;"></td>',
        '  <td>' + (pr.rowIndex + 1) + '</td>',
        '  <td>' + badge + warnHtml + '</td>',
        '  <td>' + escHtml(pr.displaySummary) + '</td>',
        '</tr>'
      ].join('');
    }).join('');

    return [
      '<div class="si-kpi-grid">',
      '  <div class="si-kpi"><div class="si-kpi-val" style="color:#16a34a;">' + st.newRows + '</div><div class="si-kpi-lbl">🆕 新規行</div></div>',
      '  <div class="si-kpi"><div class="si-kpi-val" style="color:#d97706;">' + st.changedRows + '</div><div class="si-kpi-lbl">✏️ 変更・追記行</div></div>',
      '  <div class="si-kpi"><div class="si-kpi-val" style="color:#64748b;">' + st.unchangedRows + '</div><div class="si-kpi-lbl">⏭️ 変更なし</div></div>',
      '  <div class="si-kpi"><div class="si-kpi-val" style="color:#dc2626;">' + st.unmatchedFields + '</div><div class="si-kpi-lbl">⚠️ 圃場未登録</div></div>',
      '</div>',
      '<div class="si-card">',
      '  <div style="display:flex; flex-wrap:wrap; gap:14px; align-items:center; justify-content:space-between;">',
      '    <div style="display:flex; flex-direction:column; gap:6px;">',
      '      <label style="font-size:12px; font-weight:800; color:#334155;">重複・変更行の扱い:</label>',
      '      <select id="siDuplicateModeSelect" class="si-select">',
      '        <option value="diff_add"' + (state.duplicateMode === 'diff_add' ? ' selected' : '') + '>🔄 差分だけ追加（新規行・新しく追記された日付のみ登録）</option>',
      '        <option value="overwrite"' + (state.duplicateMode === 'overwrite' ? ' selected' : '') + '>✏️ 新規追加＋既存を上書き更新</option>',
      '        <option value="force_add"' + (state.duplicateMode === 'force_add' ? ' selected' : '') + '>➕ チェック行をすべて新規追加</option>',
      '      </select>',
      '    </div>',
      '    <div style="display:flex; flex-direction:column; gap:6px; font-size:12px; font-weight:700;">',
      '      <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">',
      '        <input type="checkbox" id="siSaveWorkbookChk"' + (state.saveWorkbookSnapshot ? ' checked' : '') + '> 💾 このシートを丸ごと保存しておく（次回は差分だけ読み込み）',
      '      </label>',
      state.targetType === 'cultivation' ? '<label style="display:flex; align-items:center; gap:6px; cursor:pointer;"><input type="checkbox" id="siOtherAsWorkChk"' + (state.otherAsWorkRecord ? ' checked' : '') + '> 📅 「その他」列が日付なら作業記録としても登録する</label>' : '',
      state.targetType === 'nursery' ? '<label style="display:flex; align-items:center; gap:6px; cursor:pointer;"><input type="checkbox" id="siNurseryDrenchWorkChk"' + (state.includeNurseryDrenchWork ? ' checked' : '') + '> 💧 潅注日を作業記録にも登録する</label>' : '',
      '    </div>',
      '  </div>',
      '</div>',
      '<div class="si-card">',
      '  <div class="si-col-toolbar">',
      '    <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">',
      '      <button type="button" class="si-btn si-btn-sm" id="siSelectDiffOnlyBtn">🔄 差分のみ選択</button>',
      '      <button type="button" class="si-btn si-btn-sm" id="siSelectAllRowsBtn">✅ 全行選択</button>',
      '      <button type="button" class="si-btn si-btn-sm" id="siClearAllRowsBtn">⬜ 全解除</button>',
      '    </div>',
      '    <label style="font-size:12px; font-weight:700; display:flex; align-items:center; gap:5px; cursor:pointer;">',
      '      <input type="checkbox" id="siFilterDiffChk"' + (state.showOnlyDiffRows ? ' checked' : '') + '> 差分がある行だけ表示',
      '    </label>',
      '  </div>',
      '  <div class="si-table-wrap">',
      '    <table class="si-table">',
      '      <thead><tr><th style="width:32px;">取込</th><th style="width:46px;">行</th><th style="width:150px;">状態</th><th>取り込む内容</th></tr></thead>',
      '      <tbody>' + (tableRowsHtml || '<tr><td colspan="4" style="text-align:center; color:#94a3b8; padding:20px;">表示対象の行がありません（すべて変更なし、またはデータなし）</td></tr>') + '</tbody>',
      '    </table>',
      '  </div>',
      (rowsToShow.length > 250 ? '<div style="margin-top:6px; font-size:11px; color:#64748b;">※ プレビューは先頭250行を表示中（実行時は選択された全' + selectedRowCount + '行が保存されます）</div>' : ''),
      '</div>',
      '<div class="si-footer-nav">',
      '  <button type="button" class="si-btn" id="siBackTo3Btn"' + (state.loading ? ' disabled' : '') + '>← 列選択に戻る</button>',
      '  <button type="button" class="si-btn si-btn-success" id="siExecuteImportBtn"' + (state.loading ? ' disabled' : '') + '>🚀 ' + selectedRowCount + '行（' + selectedRecCount + '件の記録）を保存する</button>',
      '</div>'
    ].join('');
  }

  function renderWorkbooksTab() {
    if (!state.workbooks.length) {
      return '<div class="si-card"><p class="si-subtext" style="margin:0;">まだ保存されたシートはありません。「インポート」タブで「このシートを丸ごと保存しておく」を ON にして取り込むと、ここに一覧表示されます。</p></div>';
    }
    return state.workbooks.map(function (wb) {
      var schemaTitle = (TARGET_SCHEMAS[wb.targetType] && TARGET_SCHEMAS[wb.targetType].title) || wb.targetType || '未設定';
      var srcLabel = wb.sourceType === 'gsheet' ? ('🔗 Googleシート (' + (wb.fileName || wb.spreadsheetId) + ')') : ('📄 ファイル (' + (wb.fileName || '-') + ')');
      return [
        '<div class="si-card">',
        '  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">',
        '    <div>',
        '      <div style="font-size:15px; font-weight:800; color:#0f172a; margin-bottom:4px;">' + escHtml(wb.sheetName || wb.name) + ' <span class="si-badge si-badge-info">' + escHtml(schemaTitle) + '</span></div>',
        '      <div style="font-size:12px; color:#64748b; line-height:1.5;">' + escHtml(srcLabel) + '<br>行数: <b>' + wb.rowCount + '行</b> ／ 取込済キー: <b>' + wb.importedCount + '</b> ／ 最終取込: <b>' + escHtml(wb.lastImportedAt || '-') + '</b>（' + escHtml(wb.lastImportedBy || '-') + '）</div>',
        '    </div>',
        '    <div style="display:flex; gap:6px; flex-wrap:wrap;">',
        '      <button type="button" class="si-btn si-btn-sm si-wb-view" data-wb-id="' + escHtml(wb.workbookId) + '">👀 中身を見る</button>',
        '      <button type="button" class="si-btn si-btn-sm si-btn-primary si-wb-reload" data-wb-id="' + escHtml(wb.workbookId) + '">🔄 差分を再読込</button>',
        '      <button type="button" class="si-btn si-btn-sm si-btn-danger si-wb-del" data-wb-id="' + escHtml(wb.workbookId) + '">🗑️ 削除</button>',
        '    </div>',
        '  </div>',
        '</div>'
      ].join('');
    }).join('');
  }

  function renderBatchesTab() {
    if (!state.batches.length) {
      return '<div class="si-card"><p class="si-subtext" style="margin:0;">まだ取り込み履歴はありません。</p></div>';
    }
    return state.batches.map(function (b) {
      var isRolledBack = b.status === 'rolled_back';
      var schemaTitle = (TARGET_SCHEMAS[b.targetType] && TARGET_SCHEMAS[b.targetType].title) || b.targetType || '';
      var isExpanded = !!state.expandedBatchIds[b.batchId];
      var samples = Array.isArray(b.sampleItems) ? b.sampleItems : [];
      var detailHtml = '';
      if (isExpanded && samples.length) {
        detailHtml = '<div class="si-table-wrap" style="margin-top:10px; max-height:220px;"><table class="si-table"><thead><tr><th>操作</th><th>日付</th><th>圃場/区画</th><th>内容</th></tr></thead><tbody>' +
          samples.map(function (s) {
            return '<tr><td>' + escHtml(s.action) + '</td><td>' + escHtml(s.date) + '</td><td>' + escHtml(s.fieldOrSection) + '</td><td>' + escHtml(s.summary || s.workOrVariety) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      return [
        '<div class="si-card">',
        '  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">',
        '    <div>',
        '      <div style="font-size:14px; font-weight:800; color:#0f172a; margin-bottom:4px;">' + escHtml(b.sheetName || b.name) +
          (schemaTitle ? ' <span class="si-badge si-badge-info">' + escHtml(schemaTitle) + '</span>' : '') +
          (isRolledBack ? ' <span class="si-badge si-badge-warn">取消済み</span>' : ' <span class="si-badge si-badge-new">有効</span>') +
          '</div>',
        '      <div style="font-size:12px; color:#64748b;">日時: <b>' + escHtml(b.executedAt || b.createdAt || '-') + '</b> ／ 実行者: <b>' + escHtml(b.executedBy || '-') + '</b> ／ 追加: <b>' + (b.insertedCount || 0) + '</b> ／ 更新: <b>' + (b.updatedCount || 0) + '</b> ／ スキップ: <b>' + (b.skippedCount || 0) + '</b></div>',
        (isRolledBack ? '<div style="font-size:11px; color:#b91c1c; margin-top:2px;">取消日時: ' + escHtml(b.rolledBackAt || '-') + '（' + escHtml(b.rolledBackBy || '-') + '）</div>' : ''),
        '    </div>',
        '    <div style="display:flex; gap:6px; flex-wrap:wrap;">',
        (samples.length ? '<button type="button" class="si-btn si-btn-sm si-batch-toggle" data-batch-id="' + escHtml(b.batchId) + '">' + (isExpanded ? '▲ 詳細を閉じる' : '▼ 詳細を見る') + '</button>' : ''),
        (!isRolledBack ? '<button type="button" class="si-btn si-btn-sm si-btn-danger si-batch-rollback" data-batch-id="' + escHtml(b.batchId) + '"' + (state.loading ? ' disabled' : '') + '>↩️ 一括取消</button>' : ''),
        '    </div>',
        '  </div>',
        detailHtml,
        '</div>'
      ].join('');
    }).join('');
  }

  function render() {
    ensureModalMounted();
    renderMainTabs();
    var bodyEl = document.getElementById('siBody');
    if (!bodyEl) return;

    var msgHtml = state.statusMsg
      ? '<div class="si-status-msg is-' + escHtml(state.statusMsg.type || 'info') + '">' + escHtml(state.statusMsg.text) + '</div>'
      : '';

    if (state.mainTab === 'wizard') {
      var stepHtml = '';
      if (state.step === 1) stepHtml = renderWizardStep1();
      else if (state.step === 2) stepHtml = renderWizardStep2();
      else if (state.step === 3) stepHtml = renderWizardStep3();
      else stepHtml = renderWizardStep4();
      bodyEl.innerHTML = renderStepper() + msgHtml + stepHtml;
      bindWizardEvents(bodyEl);
    } else if (state.mainTab === 'workbooks') {
      bodyEl.innerHTML = msgHtml + renderWorkbooksTab();
      bindWorkbooksEvents(bodyEl);
    } else {
      bodyEl.innerHTML = msgHtml + renderBatchesTab();
      bindBatchesEvents(bodyEl);
    }
  }

  function bindWizardEvents(root) {
    root.querySelectorAll('[data-goto-step]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.loading) return;
        var targetStep = Number(btn.getAttribute('data-goto-step'));
        if (targetStep < state.step) {
          state.step = targetStep;
          state.statusMsg = null;
          render();
        }
      });
    });

    if (state.step === 1) {
      var dz = document.getElementById('siDropzone');
      var fileInp = document.getElementById('siHiddenFileInput');
      if (dz && fileInp) {
        dz.addEventListener('click', function () { if (!state.loading) fileInp.click(); });
        dz.addEventListener('dragover', function (e) { e.preventDefault(); dz.classList.add('is-dragover'); });
        dz.addEventListener('dragleave', function () { dz.classList.remove('is-dragover'); });
        dz.addEventListener('drop', function (e) {
          e.preventDefault();
          dz.classList.remove('is-dragover');
          if (!state.loading && e.dataTransfer && e.dataTransfer.files) {
            handleFilesInput(e.dataTransfer.files);
          }
        });
      }
      var gBtn = document.getElementById('siLoadGoogleBtn');
      var gInp = document.getElementById('siGoogleUrlInput');
      if (gBtn && gInp) {
        gBtn.addEventListener('click', function () { handleGoogleUrlLoad(gInp.value); });
      }
    } else if (state.step === 2) {
      root.querySelectorAll('[data-sheet-name]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var sn = btn.getAttribute('data-sheet-name');
          await applySheetSelection(sn, null);
          render();
        });
      });
      root.querySelectorAll('[data-target-type]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.targetType = btn.getAttribute('data-target-type');
          state.columnMapping = autoMapColumns(state.headers, state.targetType);
          render();
        });
      });
      var hSel = document.getElementById('siHeaderRowSelect');
      if (hSel) {
        hSel.addEventListener('change', function () {
          var sheet = state.sheets.find(function (s) { return s.name === state.selectedSheetName; });
          if (!sheet) return;
          state.headerRowIndex = Number(hSel.value) || 0;
          var parsed = buildHeadersAndDataRows(sheet.matrix, state.headerRowIndex);
          state.headers = parsed.headers;
          state.dataRows = parsed.dataRows;
          state.columnMapping = autoMapColumns(state.headers, state.targetType);
          render();
        });
      }
      var back1 = document.getElementById('siBackTo1Btn');
      if (back1) back1.addEventListener('click', function () { state.step = 1; state.statusMsg = null; render(); });
      var to3 = document.getElementById('siToStep3Btn');
      if (to3) to3.addEventListener('click', function () { state.step = 3; state.statusMsg = null; render(); });
    } else if (state.step === 3) {
      root.querySelectorAll('.si-col-chk').forEach(function (chk) {
        chk.addEventListener('change', function () {
          var idx = Number(chk.getAttribute('data-col-idx'));
          var cur = state.columnMapping[idx] || { selected: false, fieldKey: 'other' };
          cur.selected = chk.checked;
          state.columnMapping[idx] = cur;
          render();
        });
      });
      root.querySelectorAll('.si-col-map-sel').forEach(function (sel) {
        sel.addEventListener('change', function () {
          var idx = Number(sel.getAttribute('data-col-idx'));
          var nextKey = sel.value;
          var schema = TARGET_SCHEMAS[state.targetType] || TARGET_SCHEMAS.cultivation;
          var def = schema.fields.find(function (f) { return f.key === nextKey; });
          if (def && !def.multi) {
            Object.keys(state.columnMapping).forEach(function (k) {
              var kNum = Number(k);
              if (kNum !== idx && state.columnMapping[k] && state.columnMapping[k].fieldKey === nextKey) {
                state.columnMapping[k].fieldKey = 'other';
              }
            });
          }
          state.columnMapping[idx] = { selected: true, fieldKey: nextKey };
          render();
        });
      });
      var selAll = document.getElementById('siColSelectAllBtn');
      if (selAll) {
        selAll.addEventListener('click', function () {
          for (var c = 0; c < state.headers.length; c++) {
            var cur = state.columnMapping[c] || { fieldKey: 'other' };
            state.columnMapping[c] = { selected: true, fieldKey: cur.fieldKey || 'other' };
          }
          render();
        });
      }
      var selAuto = document.getElementById('siColAutoBtn');
      if (selAuto) {
        selAuto.addEventListener('click', function () {
          state.columnMapping = autoMapColumns(state.headers, state.targetType);
          render();
        });
      }
      var selClr = document.getElementById('siColClearBtn');
      if (selClr) {
        selClr.addEventListener('click', function () {
          for (var c = 0; c < state.headers.length; c++) {
            var cur = state.columnMapping[c] || { fieldKey: 'other' };
            state.columnMapping[c] = { selected: false, fieldKey: cur.fieldKey || 'other' };
          }
          render();
        });
      }
      var yrInp = document.getElementById('siDefaultYearInput');
      if (yrInp) yrInp.addEventListener('change', function () { state.defaultYear = yrInp.value; render(); });
      var cpInp = document.getElementById('siDefaultCropInput');
      if (cpInp) cpInp.addEventListener('input', function () { state.defaultCrop = cpInp.value; });
      var back2 = document.getElementById('siBackTo2Btn');
      if (back2) back2.addEventListener('click', function () { state.step = 2; state.statusMsg = null; render(); });
      var to4 = document.getElementById('siToStep4Btn');
      if (to4) {
        to4.addEventListener('click', function () {
          if (!getSelectedColumns(state.headers, state.columnMapping).length) {
            state.statusMsg = { type: 'error', text: '少なくとも1つの列を選択してください。' };
            render();
            return;
          }
          state.statusMsg = null;
          rebuildPreview();
          state.step = 4;
          render();
        });
      }
    } else if (state.step === 4) {
      var dupSel = document.getElementById('siDuplicateModeSelect');
      if (dupSel) dupSel.addEventListener('change', function () { state.duplicateMode = dupSel.value; });
      var saveChk = document.getElementById('siSaveWorkbookChk');
      if (saveChk) saveChk.addEventListener('change', function () { state.saveWorkbookSnapshot = saveChk.checked; });
      var othWorkChk = document.getElementById('siOtherAsWorkChk');
      if (othWorkChk) othWorkChk.addEventListener('change', function () { state.otherAsWorkRecord = othWorkChk.checked; rebuildPreview(); render(); });
      var drenchChk = document.getElementById('siNurseryDrenchWorkChk');
      if (drenchChk) drenchChk.addEventListener('change', function () { state.includeNurseryDrenchWork = drenchChk.checked; rebuildPreview(); render(); });
      var filtChk = document.getElementById('siFilterDiffChk');
      if (filtChk) filtChk.addEventListener('change', function () { state.showOnlyDiffRows = filtChk.checked; render(); });

      root.querySelectorAll('.si-row-chk').forEach(function (chk) {
        chk.addEventListener('change', function () {
          var rIdx = Number(chk.getAttribute('data-row-idx'));
          var hit = state.previewRows.find(function (p) { return p.rowIndex === rIdx; });
          if (hit) hit.selected = chk.checked;
          render();
        });
      });
      var btnDiff = document.getElementById('siSelectDiffOnlyBtn');
      if (btnDiff) btnDiff.addEventListener('click', function () {
        state.previewRows.forEach(function (p) { p.selected = p.diffStatus !== 'unchanged' && p.records.length > 0; });
        render();
      });
      var btnAll = document.getElementById('siSelectAllRowsBtn');
      if (btnAll) btnAll.addEventListener('click', function () {
        state.previewRows.forEach(function (p) { p.selected = p.records.length > 0; });
        render();
      });
      var btnClr = document.getElementById('siClearAllRowsBtn');
      if (btnClr) btnClr.addEventListener('click', function () {
        state.previewRows.forEach(function (p) { p.selected = false; });
        render();
      });
      var back3 = document.getElementById('siBackTo3Btn');
      if (back3) back3.addEventListener('click', function () { state.step = 3; state.statusMsg = null; render(); });
      var execBtn = document.getElementById('siExecuteImportBtn');
      if (execBtn) execBtn.addEventListener('click', executeImport);
    }
  }

  function bindWorkbooksEvents(root) {
    root.querySelectorAll('.si-wb-view').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openSavedSheetViewer(btn.getAttribute('data-wb-id'));
      });
    });
    root.querySelectorAll('.si-wb-reload').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var wbId = btn.getAttribute('data-wb-id');
        state.loading = true;
        state.statusMsg = { type: 'info', text: '保存済みシート設定を読み込んでいます…' };
        render();
        try {
          var res = await global.callGAS('sheetImport_getWorkbook', { workbookId: wbId });
          var wb = res && res.workbook;
          if (!wb) throw new Error('保存済みシートが見つかりませんでした。');
          state.loading = false;
          state.statusMsg = null;
          if (wb.sourceType === 'gsheet' && wb.sourceUrl) {
            await handleGoogleUrlLoad(wb.sourceUrl, wb);
          } else {
            state.reloadTargetWorkbook = wb;
            state.mainTab = 'wizard';
            state.step = 1;
            state.statusMsg = {
              type: 'info',
              text: 'ファイル選択ダイアログで最新の「' + (wb.fileName || wb.sheetName) + '」を選択してください。前回設定で即差分比較します。'
            };
            render();
            var fi = document.getElementById('siHiddenFileInput');
            if (fi) fi.click();
          }
        } catch (err) {
          state.loading = false;
          state.statusMsg = { type: 'error', text: (err && err.message) || String(err) };
          render();
        }
      });
    });
    root.querySelectorAll('.si-wb-del').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var wbId = btn.getAttribute('data-wb-id');
        if (!global.confirm('この保存済みシートを削除しますか？\n（すでに取り込み済みの作業記録・育苗記録は消えません）')) return;
        try {
          await global.callGAS('sheetImport_deleteWorkbook', { workbookId: wbId });
          await refreshMasterLists();
          state.statusMsg = { type: 'success', text: '保存済みシートを削除しました。' };
        } catch (err) {
          state.statusMsg = { type: 'error', text: (err && err.message) || String(err) };
        }
        render();
      });
    });
  }

  function bindBatchesEvents(root) {
    root.querySelectorAll('.si-batch-toggle').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-batch-id');
        state.expandedBatchIds[id] = !state.expandedBatchIds[id];
        render();
      });
    });
    root.querySelectorAll('.si-batch-rollback').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-batch-id');
        if (!global.confirm('この取り込みで追加された記録をすべて削除（一括取消）しますか？')) return;
        state.loading = true;
        state.statusMsg = { type: 'info', text: '取り込みを一括取消しています…' };
        render();
        try {
          var res = await global.callGAS('sheetImport_rollbackBatch', {
            batchId: id,
            userName: getActorName()
          });
          await refreshMasterLists();
          state.statusMsg = {
            type: 'success',
            text: '取り込みを取り消しました（作業記録: ' + (res.deletedFieldCount || 0) + '件削除 / 育苗記録: ' + (res.deletedSowingCount || 0) + '件削除）'
          };
        } catch (err) {
          state.statusMsg = { type: 'error', text: '取消エラー: ' + ((err && err.message) || String(err)) };
        } finally {
          state.loading = false;
          render();
        }
      });
    });
  }

  async function openSheetImporterModal(opts) {
    if (typeof document === 'undefined') return;
    ensureModalMounted();
    var modal = document.getElementById('sheetImporterModal');
    if (modal) modal.classList.add('is-open');
    if (opts && opts.tab) state.mainTab = opts.tab;
    render();
    await refreshMasterLists();
    render();
  }

  function closeSheetImporterModal() {
    var modal = document.getElementById('sheetImporterModal');
    if (modal) modal.classList.remove('is-open');
  }

  var api = {
    open: openSheetImporterModal,
    close: closeSheetImporterModal,
    TARGET_SCHEMAS: TARGET_SCHEMAS,
    _internal: {
      parseCsvText: parseCsvText,
      decodeCsvArrayBuffer: decodeCsvArrayBuffer,
      parseFlexibleDate: parseFlexibleDate,
      parseNumberVal: parseNumberVal,
      normalizeMatrix: normalizeMatrix,
      autoDetectHeaderRow: autoDetectHeaderRow,
      buildHeadersAndDataRows: buildHeadersAndDataRows,
      autoDetectTargetType: autoDetectTargetType,
      autoMapColumns: autoMapColumns,
      computeDiffAndBuildRecords: computeDiffAndBuildRecords,
      hashStr: hashStr
    }
  };

  if (typeof global !== 'undefined') {
    global.openSheetImporterModal = openSheetImporterModal;
    global.closeSheetImporterModal = closeSheetImporterModal;
    global.PassionMapSheetImporter = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
