const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function randomForSeed(seed) {
    return () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function loadGenerator() {
    const html = readFileSync(path.join(__dirname, '../index.html'), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const canvas = { getContext: () => ({ fillRect() {}, strokeRect() {} }) };
    const element = { addEventListener() {}, classList: { remove() {} } };
    const math = Object.create(Math);
    const context = vm.createContext({
        Math: math,
        window: { innerWidth: 800, innerHeight: 600, addEventListener() {} },
        document: {
            hasFocus: () => true,
            addEventListener() {},
            getElementById: id => id === 'gameCanvas' ? canvas : id === 'board-area' ? {
                get clientWidth() { return context.window.innerWidth; },
                get clientHeight() { return context.window.innerHeight - 56; },
            } : element,
        },
        requestAnimationFrame() {},
    });
    vm.runInContext(script, context);
    return seed => {
        math.random = randomForSeed(seed);
        return vm.runInContext('generateMaze(); ({ maze, ...findSpawnPoints() })', context);
    };
}

function reachesCenter(maze, start) {
    const center = Math.floor(maze.length / 2);
    const queue = [[start.x, start.y]];
    const key = (x, y) => y * maze.length + x;
    const seen = new Set([key(start.x, start.y)]);
    for (const [x, y] of queue) {
        if (Math.abs(x - center) <= 1 && Math.abs(y - center) <= 1) return true;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nextX = x + dx;
            const nextY = y + dy;
            if (maze[nextY]?.[nextX] !== 0 || seen.has(key(nextX, nextY))) continue;
            seen.add(key(nextX, nextY));
            queue.push([nextX, nextY]);
        }
    }
    return false;
}

test('both players can reach the goal from distinct starts on seeded layouts', () => {
    const generate = loadGenerator();
    for (const seed of [...Array.from({ length: 64 }, (_, i) => i + 1), 885]) {
        const { maze, topLeftSpawn, bottomRightSpawn } = generate(seed);
        assert.notDeepEqual(topLeftSpawn, bottomRightSpawn, `seed ${seed}`);
        for (const spawn of [topLeftSpawn, bottomRightSpawn]) {
            assert.equal(maze[spawn.y][spawn.x], 0, `seed ${seed}: open spawn`);
            assert.equal(reachesCenter(maze, spawn), true, `seed ${seed}: reachable goal`);
        }
    }
});


test('the maze stays square and its outer boundary stays closed', () => {
    const generate = loadGenerator();
    for (let seed = 1; seed <= 64; seed++) {
        const { maze } = generate(seed);
        const last = maze.length - 1;
        assert.ok(last >= 4, `seed ${seed}: space for the goal and border`);
        for (const [index, row] of maze.entries()) {
            assert.equal(row.length, maze.length, `seed ${seed}: square grid`);
            assert.equal(row[0], 1, `seed ${seed}: left wall`);
            assert.equal(row[last], 1, `seed ${seed}: right wall`);
            if (index === 0 || index === last) {
                assert.ok(row.every(tile => tile === 1), `seed ${seed}: top and bottom walls`);
            }
        }
    }
});

test('the displayed goal is a full 3-by-3 open area on generated layouts', () => {
    const generate = loadGenerator();
    for (let seed = 1; seed <= 64; seed++) {
        const { maze, topLeftSpawn, bottomRightSpawn } = generate(seed);
        const center = Math.floor(maze.length / 2);
        for (let y = center - 1; y <= center + 1; y++) {
            for (let x = center - 1; x <= center + 1; x++) {
                assert.equal(maze[y][x], 0, `seed ${seed}: goal tile at ${x},${y} is open`);
            }
        }
        for (const { x, y } of [topLeftSpawn, bottomRightSpawn]) {
            assert.ok(Math.abs(x - center) > 1 || Math.abs(y - center) > 1,
                `seed ${seed}: a player does not start in the goal`);
        }
    }
});

test('every open tile belongs to one connected maze on seeded layouts', () => {
    const generate = loadGenerator();
    for (let seed = 1; seed <= 64; seed++) {
        const { maze, topLeftSpawn } = generate(seed);
        const size = maze.length;
        const queue = [[topLeftSpawn.x, topLeftSpawn.y]];
        const seen = new Set([topLeftSpawn.y * size + topLeftSpawn.x]);
        for (const [x, y] of queue) {
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = x + dx, ny = y + dy;
                const key = ny * size + nx;
                if (maze[ny]?.[nx] !== 0 || seen.has(key)) continue;
                seen.add(key);
                queue.push([nx, ny]);
            }
        }
        const openTiles = maze.flat().filter(tile => tile === 0).length;
        assert.equal(seen.size, openTiles, `seed ${seed}: no disconnected corridors`);
    }
});
