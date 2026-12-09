/**
 * 席替えロジックの中核モジュール (Python app.py からの移植)
 * ブラウザ (ES Module) と Node.js の双方で動作する。
 */

/**
 * テキストエリアから貼り付けられた生徒データをパースする
 * @param {string} dataString
 * @returns {Array<{id: number, number: string, name: string, name_kana: string, name_en: string}>}
 */
export function parseStudentData(dataString) {
    if (!dataString || !dataString.trim()) return [];
    const students = [];
    const lines = dataString.trim().split(/\r?\n/);
    lines.forEach((line, i) => {
        const parts = line
            .replace(/\u3000/g, '\t')
            .split('\t')
            .map(p => p.trim())
            .filter(p => p.length > 0);
        if (parts.length >= 3) {
            students.push({
                id: i + 1,
                number: parts[0],
                name: parts[1],
                name_kana: parts[2],
                name_en: parts.length > 3 ? parts[3] : '',
            });
        }
    });
    return students;
}

/**
 * IDから生徒情報を取得する
 * @param {Array} students
 * @param {number} studentId
 */
export function getStudentById(students, studentId) {
    if (!students) return null;
    return students.find(s => s.id === studentId) || null;
}

/**
 * 座標 [r, c] をキー文字列 "r,c" に変換
 * @param {number} r
 * @param {number} c
 */
export function posKey(r, c) {
    return `${r},${c}`;
}

/**
 * 指定された座席の隣接（縦横斜め）の座席座標を返す
 * @param {number} r
 * @param {number} c
 * @param {Map<string, any>} seatMap
 * @returns {Array<[number, number]>}
 */
export function getNeighbors(r, c, seatMap) {
    const neighbors = [];
    for (const dr of [-1, 0, 1]) {
        for (const dc of [-1, 0, 1]) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (seatMap.has(posKey(nr, nc))) {
                neighbors.push([nr, nc]);
            }
        }
    }
    return neighbors;
}

/**
 * 偏りのない一様乱数整数 [0, max) を返す (crypto.getRandomValues + リジェクションサンプリング)
 * @param {number} max
 * @returns {number}
 */
export function randomInt(max) {
    if (max <= 1) return 0;
    const cryptoObj = globalThis.crypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
        const range = 0x100000000;
        const limit = range - (range % max);
        const buf = new Uint32Array(1);
        let value;
        do {
            cryptoObj.getRandomValues(buf);
            value = buf[0];
        } while (value >= limit);
        return value % max;
    }
    return Math.floor(Math.random() * max);
}

/**
 * Fisher-Yates シャッフル (in-place)
 * @param {Array} array
 */
function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

/**
 * 最前列・最後列の候補座席プールを取得する
 * 従来の slice(0, count) だと左端・右端に偏るため、同じ行の全座席を候補に含める
 * @param {Array<[number, number]>} sortedSeats 行・列で昇順ソート済みの座席配列
 * @param {number} count 対象生徒数
 * @param {'front'|'back'} side
 * @returns {Array<[number, number]>}
 */
function getSectionSeats(sortedSeats, count, side) {
    if (count <= 0 || sortedSeats.length === 0) return [];
    const targetSlice = side === 'front' ? sortedSeats.slice(0, count) : sortedSeats.slice(-count);
    const boundaryRow = side === 'front'
        ? targetSlice[targetSlice.length - 1][0]
        : targetSlice[0][0];
    return sortedSeats.filter(([r]) => (side === 'front' ? r <= boundaryRow : r >= boundaryRow));
}

/**
 * 席替えロジックの中核クラス
 */
export class SeatingArranger {
    /**
     * @param {Array} students
     * @param {Array<[number, number]>} activeSeats
     * @param {Object} constraints
     */
    constructor(students, activeSeats, constraints) {
        this.students = students;
        this.studentIds = new Set(students.map(s => s.id));
        this.activeSeats = activeSeats.map(([r, c]) => [r, c]);
        this.constraints = constraints || {};
        this.seatMap = new Map(this.activeSeats.map(pos => [posKey(pos[0], pos[1]), null]));
    }

    /**
     * 配置を評価し、違反点の合計を返す（低いほど良い）
     * @param {Map<string, number|null>} arrangement
     * @returns {number}
     */
    _evaluate(arrangement) {
        let score = 0;
        const studentPositions = new Map();
        for (const [key, sid] of arrangement.entries()) {
            if (sid !== null && sid !== undefined) {
                const [r, c] = key.split(',').map(Number);
                studentPositions.set(sid, [r, c]);
            }
        }

        for (const pair of this.constraints.apart || []) {
            if (studentPositions.has(pair[0]) && studentPositions.has(pair[1])) {
                const pos1 = studentPositions.get(pair[0]);
                const pos2 = studentPositions.get(pair[1]);
                const neighbors = getNeighbors(pos1[0], pos1[1], this.seatMap);
                if (neighbors.some(([nr, nc]) => nr === pos2[0] && nc === pos2[1])) {
                    score += 10;
                }
            }
        }

        for (const pair of this.constraints.together || []) {
            if (studentPositions.has(pair[0]) && studentPositions.has(pair[1])) {
                const pos1 = studentPositions.get(pair[0]);
                const pos2 = studentPositions.get(pair[1]);
                const neighbors = getNeighbors(pos1[0], pos1[1], this.seatMap);
                if (!neighbors.some(([nr, nc]) => nr === pos2[0] && nc === pos2[1])) {
                    score += 10;
                }
            }
        }

        if (this.activeSeats.length > 0) {
            const sortedSeats = [...this.activeSeats].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
            const frontStudentIds = this.constraints.front || [];
            if (frontStudentIds.length > 0) {
                const frontSectionSeats = new Set(
                    getSectionSeats(sortedSeats, frontStudentIds.length, 'front').map(([r, c]) => posKey(r, c))
                );
                for (const sid of frontStudentIds) {
                    if (studentPositions.has(sid)) {
                        const [r, c] = studentPositions.get(sid);
                        if (!frontSectionSeats.has(posKey(r, c))) {
                            score += 1;
                        }
                    }
                }
            }

            const backStudentIds = this.constraints.back || [];
            if (backStudentIds.length > 0) {
                const backSectionSeats = new Set(
                    getSectionSeats(sortedSeats, backStudentIds.length, 'back').map(([r, c]) => posKey(r, c))
                );
                for (const sid of backStudentIds) {
                    if (studentPositions.has(sid)) {
                        const [r, c] = studentPositions.get(sid);
                        if (!backSectionSeats.has(posKey(r, c))) {
                            score += 1;
                        }
                    }
                }
            }
        }

        return score;
    }

    /**
     * 手続き的アルゴリズムで配置を生成する。
     * 成功すれば Map<"r,c", sid|null> を、失敗すれば null を返す。
     * @returns {Map<string, number|null>|null}
     */
    solve() {
        const arrangement = new Map(this.activeSeats.map(([r, c]) => [posKey(r, c), null]));
        const placedSids = new Set();

        // 1. 固定席を配置
        for (const item of this.constraints.fixed || []) {
            const sid = item.student_id;
            const key = posKey(item.pos[0], item.pos[1]);
            if (arrangement.has(key) && arrangement.get(key) === null && this.studentIds.has(sid)) {
                arrangement.set(key, sid);
                placedSids.add(sid);
            } else {
                return null;
            }
        }

        // 2. 最前列・最後列を配置
        const sortedSeats = [...this.activeSeats].sort((a, b) => a[0] - b[0] || a[1] - b[1]);

        const frontSids = (this.constraints.front || []).filter(
            sid => !placedSids.has(sid) && this.studentIds.has(sid)
        );
        if (frontSids.length > 0) {
            const availableFront = getSectionSeats(sortedSeats, frontSids.length, 'front')
                .filter(([r, c]) => arrangement.get(posKey(r, c)) === null);
            if (availableFront.length < frontSids.length) return null;
            shuffle(frontSids);
            shuffle(availableFront);
            frontSids.forEach((sid, i) => {
                const [r, c] = availableFront[i];
                arrangement.set(posKey(r, c), sid);
                placedSids.add(sid);
            });
        }

        const backSids = (this.constraints.back || []).filter(
            sid => !placedSids.has(sid) && this.studentIds.has(sid)
        );
        if (backSids.length > 0) {
            const availableBack = getSectionSeats(sortedSeats, backSids.length, 'back')
                .filter(([r, c]) => arrangement.get(posKey(r, c)) === null);
            if (availableBack.length < backSids.length) return null;
            shuffle(backSids);
            shuffle(availableBack);
            backSids.forEach((sid, i) => {
                const [r, c] = availableBack[i];
                arrangement.set(posKey(r, c), sid);
                placedSids.add(sid);
            });
        }

        // 3. くっつけたいペアを配置
        const togetherPairs = (this.constraints.together || []).filter(
            p => !placedSids.has(p[0]) && !placedSids.has(p[1]) && this.studentIds.has(p[0]) && this.studentIds.has(p[1])
        );
        shuffle(togetherPairs);
        let emptySeats = [];
        for (const [key, sid] of arrangement.entries()) {
            if (sid === null) {
                const [r, c] = key.split(',').map(Number);
                emptySeats.push([r, c]);
            }
        }
        shuffle(emptySeats);

        for (const pair of togetherPairs) {
            let placed = false;
            for (const seat1 of emptySeats) {
                const key1 = posKey(seat1[0], seat1[1]);
                if (arrangement.get(key1) === null) {
                    const neighbors = getNeighbors(seat1[0], seat1[1], this.seatMap);
                    const emptyNeighbors = neighbors.filter(([nr, nc]) => arrangement.get(posKey(nr, nc)) === null);
                    if (emptyNeighbors.length > 0) {
                        const seat2 = emptyNeighbors[randomInt(emptyNeighbors.length)];
                        const key2 = posKey(seat2[0], seat2[1]);
                        arrangement.set(key1, pair[0]);
                        arrangement.set(key2, pair[1]);
                        placedSids.add(pair[0]);
                        placedSids.add(pair[1]);
                        emptySeats = emptySeats.filter(([r, c]) => {
                            const k = posKey(r, c);
                            return k !== key1 && k !== key2;
                        });
                        placed = true;
                        break;
                    }
                }
            }
            if (!placed) return null;
        }

        // 4. 残りの生徒をランダムに配置
        const remainingSids = [...this.studentIds].filter(sid => !placedSids.has(sid));
        const finalEmptySeats = [];
        for (const [key, sid] of arrangement.entries()) {
            if (sid === null) {
                finalEmptySeats.push(key);
            }
        }
        if (remainingSids.length !== finalEmptySeats.length) return null;

        shuffle(remainingSids);
        finalEmptySeats.forEach((key, i) => {
            arrangement.set(key, remainingSids[i]);
        });

        // 5. 最終検証
        if (this._evaluate(arrangement) === 0) {
            return arrangement;
        }
        return null;
    }

    /**
     * ルーレット用の完全ランダム配置を生成する
     * @returns {Map<string, number|null>}
     */
    generateInitialArrangement() {
        const arrangement = new Map(this.activeSeats.map(([r, c]) => [posKey(r, c), null]));
        const studentsToPlace = this.students.map(s => s.id);
        shuffle(studentsToPlace);
        this.activeSeats.forEach(([r, c], i) => {
            if (i < studentsToPlace.length) {
                arrangement.set(posKey(r, c), studentsToPlace[i]);
            }
        });
        return arrangement;
    }
}

/**
 * 制約から非公開・公開の最前列/最後列を統合して返す
 * @param {Object} constraints
 */
export function getFinalConstraints(constraints) {
    const finalConstraints = { ...(constraints || {}) };
    const secretFront = new Set(finalConstraints.secret_front || []);
    const publicFront = new Set(finalConstraints.public_front || []);
    finalConstraints.front = [...new Set([...secretFront, ...publicFront])];

    const secretBack = new Set(finalConstraints.secret_back || []);
    const publicBack = new Set(finalConstraints.public_back || []);
    finalConstraints.back = [...new Set([...secretBack, ...publicBack])];

    return finalConstraints;
}

/**
 * 配置 Map を配列形式 [{pos: [r, c], student}] に変換する
 */
function arrangementMapToList(arrangementMap, students) {
    const list = [];
    for (const [key, sid] of arrangementMap.entries()) {
        const [r, c] = key.split(',').map(Number);
        list.push({
            pos: [r, c],
            student: sid !== null && sid !== undefined ? getStudentById(students, sid) : null,
        });
    }
    return list;
}

/**
 * 配置 Map の同一性判定用シリアライズ文字列
 */
function serializeArrangement(arrangementMap) {
    return [...arrangementMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}:${v ?? ''}`)
        .join('|');
}

/**
 * 席替え案（正解5件＋ダミー15件）を生成する
 * @param {Array} students
 * @param {Array<[number, number]>} activeSeats
 * @param {Object} constraints
 */
export function generateArrangements(students, activeSeats, constraints) {
    const finalConstraints = getFinalConstraints(constraints);
    const arranger = new SeatingArranger(students, activeSeats, finalConstraints);

    const solutions = [];
    const seen = new Set();
    let attempts = 0;

    while (solutions.length < 5 && attempts < 500) {
        const arrangement = arranger.solve();
        if (arrangement) {
            const sig = serializeArrangement(arrangement);
            if (!seen.has(sig)) {
                seen.add(sig);
                solutions.push(arrangement);
            }
        }
        attempts++;
    }

    if (solutions.length === 0) {
        return {
            error: '条件を満たす席替え案を見つけられませんでした。条件が厳しすぎるか、矛盾している可能性があります。',
            solutions: [],
            randoms: [],
        };
    }

    const randomsNeeded = 20 - solutions.length;
    const randoms = Array.from({ length: randomsNeeded }, () => arranger.generateInitialArrangement());

    return {
        solutions: solutions.map(sol => arrangementMapToList(sol, students)),
        randoms: randoms.map(rnd => arrangementMapToList(rnd, students)),
    };
}

/**
 * 出席番号順（左前から列優先）の配置を生成する
 * @param {Array} studentsOriginal
 * @param {Array<[number, number]>} activeSeats
 * @param {Object} constraints
 */
export function generateOrderedArrangement(studentsOriginal, activeSeats, constraints) {
    const finalConstraints = getFinalConstraints(constraints);
    const excludedIds = new Set(finalConstraints.exclude || []);
    const studentsNeedingSeats = studentsOriginal.filter(s => !excludedIds.has(s.id));

    if (activeSeats.length < studentsNeedingSeats.length) {
        return {
            error: `座席数は${activeSeats.length}個、生徒数は${studentsNeedingSeats.length}人で一致しません。座席指定をし直すか、除外生徒を選択してください。`,
        };
    }

    // 列 (c) 優先、次に行 (r) でソート
    const sortedSeats = [...activeSeats].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const sortedStudents = [...studentsNeedingSeats].sort((a, b) => parseInt(a.number, 10) - parseInt(b.number, 10));

    const frontSids = new Set(finalConstraints.front || []);
    const backSids = new Set(finalConstraints.back || []);

    const frontStudents = sortedStudents.filter(s => frontSids.has(s.id));
    const backStudents = sortedStudents.filter(s => backSids.has(s.id));
    const middleStudents = sortedStudents.filter(s => !frontSids.has(s.id) && !backSids.has(s.id));

    const finalArrangementMap = new Map();
    let seatIdx = 0;
    for (const student of frontStudents) {
        finalArrangementMap.set(posKey(sortedSeats[seatIdx][0], sortedSeats[seatIdx][1]), student);
        seatIdx++;
    }
    for (const student of middleStudents) {
        finalArrangementMap.set(posKey(sortedSeats[seatIdx][0], sortedSeats[seatIdx][1]), student);
        seatIdx++;
    }
    const reversedBack = [...backStudents].reverse();
    reversedBack.forEach((student, i) => {
        const seat = sortedSeats[sortedSeats.length - 1 - i];
        finalArrangementMap.set(posKey(seat[0], seat[1]), student);
    });

    const arrangement = [];
    for (const [key, student] of finalArrangementMap.entries()) {
        const [r, c] = key.split(',').map(Number);
        arrangement.push({ pos: [r, c], student });
    }
    return { arrangement };
}

/**
 * 最終配置が制約を満たしているか検証し、設定内容も返す
 * @param {Array} arrangementList
 * @param {Object} constraints
 * @param {Array} allStudents
 */
export function verifyArrangement(arrangementList, constraints, allStudents) {
    const finalConstraints = getFinalConstraints(constraints);
    const arrangement = new Map();
    for (const item of arrangementList || []) {
        if (item && item.pos && item.student) {
            arrangement.set(posKey(item.pos[0], item.pos[1]), item.student);
        }
    }

    const verificationResults = {};

    for (const [key, student] of arrangement.entries()) {
        if (!student) continue;
        const [r, c] = key.split(',').map(Number);
        const sid = student.id;
        const messages = [];
        const tags = [];
        let status = 'ok';

        for (const f of finalConstraints.fixed || []) {
            if (f.student_id === sid && f.pos[0] === r && f.pos[1] === c) {
                messages.push('✅ 固定席');
            }
        }

        if ((finalConstraints.front || []).includes(sid)) {
            messages.push('✅ 最前列希望');
        }

        if ((finalConstraints.back || []).includes(sid)) {
            messages.push('✅ 最後列希望');
        }

        const neighborSids = new Set();
        for (const [nr, nc] of getNeighbors(r, c, arrangement)) {
            const neighbor = arrangement.get(posKey(nr, nc));
            if (neighbor) {
                neighborSids.add(neighbor.id);
            }
        }

        for (const pair of finalConstraints.together || []) {
            if (pair.includes(sid)) {
                tags.push('together');
                const otherSid = pair[0] === sid ? pair[1] : pair[0];
                const otherStudent = getStudentById(allStudents, otherSid);
                const otherName = otherStudent ? otherStudent.name : String(otherSid);
                if (neighborSids.has(otherSid)) {
                    messages.push(`💖 ${otherName}と隣`);
                } else {
                    messages.push(`💔 ${otherName}と離れている`);
                    status = 'error';
                }
            }
        }

        for (const pair of finalConstraints.apart || []) {
            if (pair.includes(sid)) {
                tags.push('apart');
                const otherSid = pair[0] === sid ? pair[1] : pair[0];
                const otherStudent = getStudentById(allStudents, otherSid);
                const otherName = otherStudent ? otherStudent.name : String(otherSid);
                if (neighborSids.has(otherSid)) {
                    messages.push(`❌ ${otherName}と隣`);
                    status = 'error';
                }
            }
        }

        verificationResults[sid] = { status, messages, tags };
    }

    return {
        arrangement: arrangementList,
        verification: verificationResults,
        constraints: finalConstraints,
        all_students: allStudents,
    };
}
