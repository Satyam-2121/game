const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadGame(fillRect = () => {}) {
    const inputHandlers = {};
    const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const element = {
        classList: { add() {}, remove() {} },
        addEventListener(type, handler) { inputHandlers[type] = handler; },
        focus() { context.document.activeElement = this; },
    };
    const canvas = { getContext: () => ({ fillRect, strokeRect() {} }) };
    const context = vm.createContext({
        window: {
            innerWidth: 800,
            innerHeight: 600,
            addEventListener(type, handler) { inputHandlers[type] = handler; },
        },
        document: {
            hasFocus: () => true,
            getElementById: id => id === 'gameCanvas' ? canvas : id === 'board-area' ? {
                get clientWidth() { return context.window.innerWidth; },
                get clientHeight() { return context.window.innerHeight - 56; },
            } : element,
            addEventListener(type, handler) { inputHandlers[type] = handler; },
        },
        requestAnimationFrame() {},
    });
    vm.runInContext(script, context);
    const run = code => vm.runInContext(code, context);
    run.key = (type, event) => {
        let prevented = false;
        inputHandlers[type]({ ...event, preventDefault() { prevented = true; } });
        return prevented;
    };
    run.setHidden = hidden => {
        context.document.hidden = hidden;
        inputHandlers.visibilitychange();
    };
    run.clickRestart = () => inputHandlers.click();
    run.setFocused = focused => inputHandlers[focused ? 'focus' : 'blur']();
    run.pauseHintVisible = () => !context.document.getElementById('pause-hint').hidden;
    run.restartHasFocus = () => context.document.activeElement === element;
    return run;
}

test('starting or resuming the tab does not advance the game for unplayed time', () => {
    const run = loadGame();
    assert.equal(run('gameLoop(1000); flashTimer'), 0);
    assert.equal(run('gameLoop(1050); flashTimer'), 50);
    run.key('keydown', { key: 'd' });
    run.setHidden(true);
    assert.equal(run('keys.d'), false);
    assert.equal(run('gameLoop(1100); gameLoop(1150); flashTimer'), 50);
    run.setHidden(false);
    assert.equal(run('gameLoop(8000); flashTimer'), 50);
    assert.equal(run('gameLoop(8050); flashTimer'), 100);
});

test('a delayed animation frame advances at most 100 ms of movement and flash time', () => {
    const run = loadGame();
    const travel = run(`
        CELL_SIZE = 20; OFFSET_X = 0; OFFSET_Y = 0;
        maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
        players[0].x = 60; players[0].y = 60; players[0].size = 14;
        players[1].x = 320; players[1].y = 320; players[1].size = 14;
        keys.d = true;
        gameLoop(1000);
        gameLoop(2500);
        players[0].x - 60;
    `);
    assert.ok(Math.abs(travel - 14.4) < 1e-9);
    assert.equal(run('flashTimer'), 100);
});

test('resizing preserves both players’ fractional maze positions and scales their sizes', () => {
    const run = loadGame();
    const readPositions = () => JSON.parse(run(`JSON.stringify(players.map(player => ({
        x: (player.x - OFFSET_X) / CELL_SIZE,
        y: (player.y - OFFSET_Y) / CELL_SIZE,
        size: player.size / CELL_SIZE,
    })))`));
    run(`players[0].x += CELL_SIZE * 0.13; players[1].y -= CELL_SIZE * 0.21;`);
    const before = readPositions();
    const originalCellSize = run('CELL_SIZE');
    run('window.innerWidth = 360; window.innerHeight = 740; resizeCanvas();');
    assert.notEqual(run('CELL_SIZE'), originalCellSize);
    for (const [i, player] of readPositions().entries()) {
        for (const key of ['x', 'y', 'size']) {
            assert.ok(Math.abs(player[key] - before[i][key]) < 1e-9,
                `resize changed player ${i + 1}’s maze-relative ${key}`);
        }
    }
});

test('a finished race stops repainting until resize or restart', () => {
    let draws = 0;
    const run = loadGame(() => { draws++; });
    run('gameLoop(1000); gameOver = true;');
    const playingDraws = draws;
    run('gameLoop(1050); gameLoop(1100);');
    assert.equal(draws, playingDraws);

    run('window.innerWidth = 640; resizeCanvas();');
    assert.ok(draws > playingDraws);
    const resizedDraws = draws;

    run.clickRestart();
    assert.equal(run('gameLoop(9000); flashTimer'), 0);
    assert.ok(draws > resizedDraws);
});

test('an unfocused window pauses a visible wall flash and hides its walls', () => {
    const fills = [];
    const run = loadGame(function () { fills.push(this.fillStyle); });
    run('gameLoop(1000); updateFlash(3); render();');
    assert.ok(fills.includes('#FFFFFF'));
    run.key('keydown', { key: 'd' });
    fills.length = 0;
    run.setFocused(false);
    assert.equal(run.pauseHintVisible(), true);
    assert.ok(fills.length > 0, 'blur repaints the canvas');
    assert.equal(fills.includes('#FFFFFF'), false);
    assert.equal(run('keys.d'), false);
    assert.equal(run('gameLoop(1050); gameLoop(1100); flashTimer'), 3000);
    run.setFocused(true);
    assert.equal(run.pauseHintVisible(), false);
    assert.equal(run('gameLoop(8000); flashTimer'), 3000);
    assert.equal(run('gameLoop(8050); flashTimer'), 3050);
    assert.ok(fills.includes('#FFFFFF'));
});

test('browser shortcuts do not move players or consume the shortcut', () => {
    const run = loadGame();
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
        assert.equal(run.key('keydown', { key: 'w', [modifier]: true }), false);
        assert.equal(run('keys.w'), false);
    }
    assert.equal(run.key('keydown', { key: 'W', shiftKey: true }), true);
    assert.equal(run('keys.w'), true);
    run.key('keyup', { key: 'w', ctrlKey: true });
    assert.equal(run('keys.w'), false);
});

test('a held movement key does not restart movement after focus returns', () => {
    const run = loadGame();
    run.key('keydown', { key: 'd', repeat: false });
    run.key('keydown', { key: 'd', repeat: true });
    assert.equal(run('keys.d'), true);
    run.setFocused(false);
    run.setFocused(true);
    assert.equal(run.key('keydown', { key: 'd', repeat: true }), true);
    assert.equal(run('keys.d'), false);
    run.key('keyup', { key: 'd' });
    run.key('keydown', { key: 'd', repeat: false });
    assert.equal(run('keys.d'), true);
});

test('a held space key leaves the result visible until a fresh press', () => {
    const run = loadGame();
    run('gameOver = true; winner = "BLUE";');
    run.key('keydown', { key: ' ', repeat: true });
    assert.equal(run('gameOver'), true);
    assert.equal(run('winner'), 'BLUE');
    run.key('keyup', { key: ' ' });
    run.key('keydown', { key: ' ', repeat: false });
    assert.equal(run('gameOver'), false);
    assert.equal(run('winner'), null);
});

test('the restart button begins a new race and clears held keys', () => {
    const run = loadGame();
    run("gameOver = true; winner = 'BLUE'; keys.d = true;");
    run.clickRestart();
    assert.equal(run("gameOver"), false);
    assert.equal(run("winner"), null);
    assert.equal(run("keys.d"), false);
});

test('a finished round moves keyboard focus to the restart button', () => {
    const run = loadGame();
    assert.equal(run.restartHasFocus(), false);
    run("winner = 'BLUE'; showWinScreen();");
    assert.equal(run.restartHasFocus(), true);
});

test('maze walls flash every three seconds and restart with the walls hidden', () => {
    const run = loadGame();
    assert.equal(run('updateFlash(2.95); wallsVisible'), false);
    assert.equal(run('updateFlash(0.10); wallsVisible'), true);
    assert.equal(run('updateFlash(0.36); wallsVisible'), false);
    assert.equal(run('updateFlash(2.60); wallsVisible'), true);
    assert.equal(run('restartGame(); updateFlash(0.15); wallsVisible'), false);
});

test('the renderer only draws wall tiles during a flash', () => {
    const fills = [];
    const run = loadGame(function () { fills.push(this.fillStyle); });
    fills.length = 0;
    run(`
        maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
        maze[0][0] = 1;
        render();
    `);
    assert.equal(fills.filter(color => color === '#000000').length, 1, 'only the background is painted black');
    assert.equal(fills.includes('#FFFFFF'), false);

    fills.length = 0;
    run('wallsVisible = true; render();');
    assert.equal(fills.filter(color => color === '#FFFFFF').length, 1, 'the wall is drawn during the flash');
});

for (const [player, left, right, up, down] of [
    [0, 'a', 'd', 'w', 's'],
    [1, 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'],
]) {
    test(`opposing keys cancel movement for player ${player + 1}`, () => {
        const run = loadGame();
        assert.equal(run(`
            CELL_SIZE = 20; OFFSET_X = 0; OFFSET_Y = 0;
            maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
            players = [{ x: 50, y: 50, size: 14 }, { x: 100, y: 100, size: 14 }];
            const before = { ...players[${player}] };
            keys.${left} = keys.${right} = keys.${up} = keys.${down} = true;
            updatePlayers(0.05);
            players[${player}].x === before.x && players[${player}].y === before.y;
        `), true);
    });
}

for (const [axis, direction] of [['x', 1], ['x', -1], ['y', 1], ['y', -1]]) {
    test(`movement cannot skip a wall along ${axis} in direction ${direction}`, () => {
        const run = loadGame();
        run(`
            CELL_SIZE = 6; OFFSET_X = 0; OFFSET_Y = 0;
            maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
            const p = { x: 18.9, y: 18.9, size: 4.2 };
            players = [p, { x: 90, y: 90, size: 4.2 }];
        `);
        const wall = direction > 0 ? 4 : 2;
        run(axis === 'x'
            ? `for (const row of maze) row[${wall}] = 1;`
            : `maze[${wall}].fill(1);`);
        const key = axis === 'x' ? (direction > 0 ? 'd' : 'a') : (direction > 0 ? 's' : 'w');
        run(`keys.${key} = true; updatePlayers(3 / PLAYER_SPEED);`);
        const position = run(`p.${axis}`);
        assert.ok(direction > 0 ? position < wall * 6 : position > (wall + 1) * 6,
            'player crossed a complete wall in one frame');
    });
}

test('collision padding stays inside players on small screens', () => {
    const run = loadGame();
    assert.equal(run(`
        CELL_SIZE = 1; OFFSET_X = 0; OFFSET_Y = 0;
        maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(1));
        maze[1][1] = 0;
        checkWallCollision(1.15, 1.15, 0.7);
    `), false);
});

test('movement covers the same distance in maze cells at different viewport sizes', () => {
    for (const cellSize of [6, 25]) {
        const run = loadGame();
        const distance = run(`
            CELL_SIZE = ${cellSize}; OFFSET_X = 0; OFFSET_Y = 0;
            maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
            const p = { x: 3 * CELL_SIZE, y: 3 * CELL_SIZE, size: 0.7 * CELL_SIZE };
            players = [p, { x: 15 * CELL_SIZE, y: 15 * CELL_SIZE, size: p.size }];
            keys.d = true;
            updatePlayers(0.1);
            p.x / CELL_SIZE - 3;
        `);
        assert.ok(Math.abs(distance - 0.72) < 1e-9);
    }
});

test('a player wins when one frame crosses the goal on a small screen', () => {
    const run = loadGame();
    assert.equal(run(`
        CELL_SIZE = 1; OFFSET_X = 0; OFFSET_Y = 0;
        maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
        gameOver = false; winner = null;
        const p = { x: 4, y: 10, size: 0.7, name: 'BLUE' };
        players = [p, { x: 16, y: 16, size: 0.7, name: 'RED' }];
        keys.d = true;
        updatePlayers(12 / PLAYER_SPEED);
        gameOver && winner === 'BLUE' && p.x < 12;
    `), true);
});

for (const [blueX, outcome, label] of [
    [6, 'RED', 'the first finisher wins even when both can reach the goal in one frame'],
    [8, 'DRAW', 'the race is a draw when both players reach the goal on the same step'],
]) {
    test(label, () => {
        const run = loadGame();
        run(`
            CELL_SIZE = 1; OFFSET_X = 0; OFFSET_Y = 0;
            maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
            players = [
                { x: ${blueX}, y: 10, size: 0.7, name: 'BLUE' },
                { x: 8, y: 11, size: 0.7, name: 'RED' },
            ];
            keys.d = keys.ArrowRight = true;
            updatePlayers(9 / PLAYER_SPEED);
        `);
        assert.equal(run('winner'), outcome);
    });
}

for (const [player, horizontal, vertical] of [[0, 'd', 's'], [1, 'ArrowRight', 'ArrowDown']]) {
    test(`player ${player + 1} travels at the same speed diagonally and horizontally`, () => {
        function distance(diagonal) {
            const run = loadGame();
            return run(`
                CELL_SIZE = 20; OFFSET_X = 0; OFFSET_Y = 0;
                maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
                players = [
                    { x: 50, y: 50, size: 14 },
                    { x: 100, y: 100, size: 14 },
                ];
                const before = { ...players[${player}] };
                keys.${horizontal} = true;
                keys.${vertical} = ${diagonal};
                updatePlayers(0.05);
                Math.hypot(players[${player}].x - before.x, players[${player}].y - before.y);
            `);
        }

        assert.ok(Math.abs(distance(false) - 7.2) < 1e-9);
        assert.ok(Math.abs(distance(true) - distance(false)) < 1e-9,
            'diagonal input grants extra movement speed');
    });
}

test('movement keys are ignored while the maze is paused or the result is shown', () => {
    const run = loadGame();
    run.setFocused(false);
    assert.equal(run.key('keydown', { key: 'd' }), false);
    run.setFocused(true);
    assert.equal(run('keys.d'), false);

    run.setHidden(true);
    assert.equal(run.key('keydown', { key: 'ArrowRight' }), false);
    run.setHidden(false);
    assert.equal(run('keys.ArrowRight'), false);

    run('gameOver = true;');
    assert.equal(run.key('keydown', { key: 'ArrowRight' }), false);
    assert.equal(run('keys.ArrowRight'), false);
});

test('a hidden tab keeps its pause status until it is visible and focused', () => {
    const run = loadGame();
    run.setHidden(true);
    assert.equal(run.pauseHintVisible(), true);
    run.setFocused(false);
    run.setFocused(true);
    assert.equal(run.pauseHintVisible(), true);
    run.setHidden(false);
    assert.equal(run.pauseHintVisible(), false);

    run.setFocused(false);
    run.setHidden(true);
    run.setHidden(false);
    assert.equal(run.pauseHintVisible(), true);
    run.setFocused(true);
    assert.equal(run.pauseHintVisible(), false);
});

test('the goal excludes the tiles directly to its right and below', () => {
    for (const [column, row, wins] of [[9, 9, true], [11.9, 11.9, true], [12, 10, false], [10, 12, false]]) {
        const run = loadGame();
        assert.equal(run(`
            CELL_SIZE = 20; OFFSET_X = 0; OFFSET_Y = 0;
            players = [{ x: ${column} * CELL_SIZE - 7, y: ${row} * CELL_SIZE - 7, size: 14, name: 'BLUE' }];
            checkWin();
            gameOver;
        `), wins, `goal check at column ${column}, row ${row}`);
    }
});

test('diagonal movement slides along a wall instead of sticking or crossing it', () => {
    const run = loadGame();
    const travel = JSON.parse(run(`
        CELL_SIZE = 20; OFFSET_X = 0; OFFSET_Y = 0;
        maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
        for (const row of maze) row[4] = 1;
        players[0].x = 67.9; players[0].y = 60; players[0].size = 14;
        players[1].x = 320; players[1].y = 320; players[1].size = 14;
        keys.d = true; keys.s = true;
        updatePlayers(0.1);
        JSON.stringify({ x: players[0].x, y: players[0].y });
    `));
    assert.equal(travel.x, 67.9);
    assert.ok(travel.y > 60);
});

test('the playable board fits inside the canvas area above the HUD', () => {
    const run = loadGame();
    const sizes = [[568, 320], [667, 375], [390, 844]];
    for (const [width, height] of sizes) {
        const board = JSON.parse(run(`
            window.innerWidth = ${width};
            window.innerHeight = ${height};
            resizeCanvas();
            JSON.stringify([canvas.width, canvas.height, OFFSET_X, OFFSET_Y, GRID_SIZE * CELL_SIZE]);
        `));
        const [canvasWidth, canvasHeight, left, top, span] = board;
        assert.equal(canvasWidth, width);
        assert.equal(canvasHeight, height - 56);
        assert.ok(left >= 0 && left + span <= canvasWidth);
        assert.ok(top >= 0 && top + span <= canvasHeight);
        run.setFocused(false);
        assert.deepEqual(JSON.parse(run('JSON.stringify([canvas.width, canvas.height, OFFSET_X, OFFSET_Y, GRID_SIZE * CELL_SIZE])')), board);
        run.setFocused(true);
    }
});

test('opposing movement keys cancel without stopping the other player', () => {
    const run = loadGame();
    run(`
        CELL_SIZE = 20; OFFSET_X = 0; OFFSET_Y = 0;
        maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
        players[0].x = 60; players[0].y = 60; players[0].size = 14;
        players[1].x = 320; players[1].y = 320; players[1].size = 14;
    `);
    for (const key of ['a', 'd', 'ArrowUp']) run.key('keydown', { key });
    run('updatePlayers(0.05)');
    assert.equal(run('players[0].x'), 60);
    assert.ok(run('players[1].y') < 320);
    run.key('keyup', { key: 'a' });
    const redBefore = run('players[1].y');
    run('updatePlayers(0.05)');
    assert.ok(run('players[0].x') > 60);
    assert.ok(run('players[1].y') < redBefore);
});

test('wall collisions occur at the same maze-relative position at every viewport size', () => {
    for (const cellSize of [1, 6, 20, 25, 40]) {
        const run = loadGame();
        run(`
            CELL_SIZE = ${cellSize}; OFFSET_X = 0; OFFSET_Y = 0;
            maze = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
            for (const row of maze) row[4] = 1;
        `);
        assert.equal(run('checkWallCollision(3.38 * CELL_SIZE, 3 * CELL_SIZE, 0.7 * CELL_SIZE)'), false);
        assert.equal(run('checkWallCollision(3.43 * CELL_SIZE, 3 * CELL_SIZE, 0.7 * CELL_SIZE)'), true);
    }
});

test('browser shortcuts clear previously held input without consuming the shortcut', () => {
    for (const [key, modifier] of [['Control', 'ctrlKey'], ['Meta', 'metaKey'], ['Alt', 'altKey']]) {
        const run = loadGame();
        run.key('keydown', { key: 'd', repeat: false });
        run.key('keydown', { key: 'ArrowLeft', repeat: false });
        assert.equal(run('keys.d && keys.ArrowLeft'), true);
        assert.equal(run.key('keydown', { key, [modifier]: true }), false);
        assert.equal(run('keys.d || keys.ArrowLeft'), false);
        run.key('keydown', { key: 'd', repeat: true });
        assert.equal(run('keys.d'), false, 'repeat cannot revive held movement');
        run.key('keyup', { key: 'd' });
        run.key('keydown', { key: 'd', repeat: false });
        assert.equal(run('keys.d'), true);
    }
});

test('changing Shift while holding WASD does not leave movement stuck', () => {
    const run = loadGame();
    run.key('keydown', { key: 'W', shiftKey: true, repeat: false });
    run.key('keydown', { key: 'ArrowRight', repeat: false });
    assert.equal(run('keys.w && keys.ArrowRight'), true);
    run.key('keyup', { key: 'Shift' });
    run.key('keyup', { key: 'w' });
    assert.equal(run('keys.w'), false);
    assert.equal(run('keys.ArrowRight'), true);

    run.key('keydown', { key: 'd', repeat: false });
    run.key('keydown', { key: 'Shift', shiftKey: true });
    run.key('keyup', { key: 'D', shiftKey: true });
    assert.equal(run('keys.d'), false);
    assert.equal(run('keys.ArrowRight'), true);
    run.key('keyup', { key: 'ArrowRight', shiftKey: true });
    assert.equal(run('Object.values(keys).some(Boolean)'), false);
});

test('an undersized board pauses play without losing maze-relative positions', () => {
    const run = loadGame();
    run('gameLoop(1000); gameLoop(1050);');
    const logical = () => JSON.parse(run('JSON.stringify(players.map(p => [(p.x-OFFSET_X)/CELL_SIZE, (p.y-OFFSET_Y)/CELL_SIZE]))'));
    const positions = logical();
    run.key('keydown', { key: 'd', repeat: false });
    run('window.innerHeight = 60; resizeCanvas();');
    assert.equal(run('isPaused()'), true);
    assert.equal(run('keys.d'), false);
    assert.equal(run.pauseHintVisible(), true);
    assert.equal(run.key('keydown', { key: 'd', repeat: false }), false);
    assert.equal(run('gameLoop(5000); flashTimer'), 50);
    run('window.innerHeight = 600; resizeCanvas();');
    assert.equal(run('isPaused()'), false);
    assert.equal(run.pauseHintVisible(), false);
    for (const [i, point] of logical().entries()) {
        assert.ok(Math.abs(point[0] - positions[i][0]) < 1e-9);
        assert.ok(Math.abs(point[1] - positions[i][1]) < 1e-9);
    }
    assert.equal(run('gameLoop(8000); flashTimer'), 50);
    assert.equal(run.key('keydown', { key: 'd', repeat: true }), true);
    assert.equal(run('keys.d'), false);
    run.key('keydown', { key: 'd', repeat: false });
    assert.equal(run('keys.d'), true);
});
