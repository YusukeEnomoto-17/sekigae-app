import test from 'node:test';
import assert from 'node:assert/strict';
import {
    parseStudentData,
    getStudentById,
    getNeighbors,
    SeatingArranger,
    getFinalConstraints,
    generateArrangements,
    generateOrderedArrangement,
    verifyArrangement,
    posKey,
} from '../public/js/seating.js';

test('parseStudentData parses tab and full-width space separated lines', () => {
    const raw = [
        '1\t山田 太郎\tヤマダ タロウ\tYamada Taro',
        '2\u3000鈴木花子\u3000スズキハナコ',
        'invalid line',
        '',
    ].join('\n');

    const students = parseStudentData(raw);
    assert.equal(students.length, 2);
    assert.deepEqual(students[0], {
        id: 1,
        number: '1',
        name: '山田 太郎',
        name_kana: 'ヤマダ タロウ',
        name_en: 'Yamada Taro',
    });
    assert.deepEqual(students[1], {
        id: 2,
        number: '2',
        name: '鈴木花子',
        name_kana: 'スズキハナコ',
        name_en: '',
    });
});

test('getStudentById returns matching student or null', () => {
    const students = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }];
    assert.deepEqual(getStudentById(students, 2), { id: 2, name: 'B' });
    assert.equal(getStudentById(students, 99), null);
    assert.equal(getStudentById(null, 1), null);
});

test('getNeighbors returns up to 8 valid neighbors', () => {
    const seatMap = new Map([
        ['0,0', null], ['0,1', null], ['0,2', null],
        ['1,0', null], ['1,1', null], ['1,2', null],
    ]);
    const nCenter = getNeighbors(0, 1, seatMap);
    assert.equal(nCenter.length, 5);
    const nCorner = getNeighbors(0, 0, seatMap);
    assert.equal(nCorner.length, 3);
});

test('SeatingArranger satisfies fixed, front, back, together, and apart constraints', () => {
    const students = Array.from({ length: 12 }, (_, i) => ({
        id: i + 1,
        number: String(i + 1),
        name: `生徒${i + 1}`,
        name_kana: `セイト${i + 1}`,
        name_en: '',
    }));

    const activeSeats = [];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
            activeSeats.push([r, c]);
        }
    }

    const constraints = getFinalConstraints({
        fixed: [{ student_id: 1, pos: [1, 1] }],
        secret_front: [2],
        public_front: [3],
        secret_back: [4],
        public_back: [],
        together: [[5, 6]],
        apart: [[7, 8]],
    });

    const result = generateArrangements(students, activeSeats, constraints);
    assert.equal(result.error, undefined);
    assert.ok(result.solutions.length >= 1 && result.solutions.length <= 5);
    assert.equal(result.solutions.length + result.randoms.length, 20);

    for (const sol of result.solutions) {
        const verification = verifyArrangement(sol, constraints, students);
        for (const sid of Object.keys(verification.verification)) {
            assert.equal(verification.verification[sid].status, 'ok');
        }
        const posOf1 = sol.find(item => item.student?.id === 1)?.pos;
        assert.deepEqual(posOf1, [1, 1]);

        const posOf2 = sol.find(item => item.student?.id === 2)?.pos;
        const posOf3 = sol.find(item => item.student?.id === 3)?.pos;
        assert.equal(posOf2[0], 0);
        assert.equal(posOf3[0], 0);

        const posOf4 = sol.find(item => item.student?.id === 4)?.pos;
        assert.equal(posOf4[0], 2);
    }
});

test('generateArrangements returns error when constraints are impossible', () => {
    const students = [
        { id: 1, number: '1', name: 'A', name_kana: 'A', name_en: '' },
        { id: 2, number: '2', name: 'B', name_kana: 'B', name_en: '' },
    ];
    // 2 adjacent seats, but students 1 and 2 must be apart
    const activeSeats = [[0, 0], [0, 1]];
    const constraints = { apart: [[1, 2]] };

    const result = generateArrangements(students, activeSeats, constraints);
    assert.ok(result.error);
    assert.equal(result.solutions.length, 0);
});

test('generateOrderedArrangement places students column-major with front/back/exclude', () => {
    const students = [
        { id: 1, number: '1', name: 'A', name_kana: 'A', name_en: '' },
        { id: 2, number: '2', name: 'B', name_kana: 'B', name_en: '' },
        { id: 3, number: '3', name: 'C', name_kana: 'C', name_en: '' },
        { id: 4, number: '4', name: 'D', name_kana: 'D', name_en: '' },
    ];
    const activeSeats = [[0, 0], [0, 1], [1, 0], [1, 1]];
    const constraints = {
        public_front: [3],
        public_back: [1],
        exclude: [4],
    };

    const result = generateOrderedArrangement(students, activeSeats, constraints);
    assert.equal(result.error, undefined);
    const map = new Map(result.arrangement.map(x => [posKey(x.pos[0], x.pos[1]), x.student.id]));
    // sortedSeats: [0,0], [1,0], [0,1], [1,1]
    // front: 3 -> [0,0]
    // middle: 2 -> [1,0]
    // back (reversed): 1 -> [1,1]
    assert.equal(map.get('0,0'), 3);
    assert.equal(map.get('1,0'), 2);
    assert.equal(map.get('1,1'), 1);
    assert.equal(map.has('0,1'), false);
});

test('front-row students are distributed across the entire front row without left-edge bias', () => {
    const students = Array.from({ length: 12 }, (_, i) => ({
        id: i + 1,
        number: String(i + 1),
        name: `S${i + 1}`,
        name_kana: `S${i + 1}`,
        name_en: '',
    }));
    const activeSeats = [];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
            activeSeats.push([r, c]);
        }
    }
    const arranger = new SeatingArranger(students, activeSeats, { front: [1] });
    const colsSeen = new Set();
    for (let i = 0; i < 60; i++) {
        const sol = arranger.solve();
        assert.ok(sol);
        for (const [key, sid] of sol.entries()) {
            if (sid === 1) {
                const [r, c] = key.split(',').map(Number);
                assert.equal(r, 0);
                colsSeen.add(c);
            }
        }
    }
    // Should appear in more than just column 0 (expected: all 4 columns)
    assert.ok(colsSeen.size >= 3, `Expected front student across columns, saw: ${[...colsSeen]}`);
});
