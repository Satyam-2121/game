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
or leaving the browser window pauses the game; return to the visible tab
and focus the window to resume. After a race, press Space or select **New maze** for a new layout.
Select **Rematch (swap starts)** to race through the same layout from opposite
starts. Both players keep their colors and controls.

## Run tests

With Node.js 20 or later, run:

```sh
node --test tests/movement.test.cjs
```

The tests load the script from `index.html` and check collision, movement,
resize, pause, and race behavior without opening a browser.
