# Ghost Maze

A two-player race through a maze whose walls are usually hidden. The first
player to reach the green center wins. Reaching it on the same movement
step is a draw.

## Play locally

Open `index.html` in a browser. No server, dependencies, or build step are
needed. Both players use the same keyboard:

| Player | Movement |
| --- | --- |
| Blue | W, A, S, D |
| Red | Arrow keys |

The walls flash briefly every three seconds of active play. Switching tabs
or leaving the browser window pauses the game. A window that is too small
to fit the maze also pauses play. Return to the visible tab, focus the window
and enlarge it if necessary to resume. Release any held movement keys and press
them again; movement does not restart automatically after focus returns.
After a race, press Space or click
**Play again** to generate a new maze.

## Run tests

With Node.js 20 or later, run:

```sh
node --test tests/*.test.cjs
```

The tests load the script from `index.html` and check collision, movement,
resize, pause, race behavior, and valid generated mazes without opening a browser.
