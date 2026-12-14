# R6 on the field

The [field page](../real-car.html) separates the 10 December checkoff, three group games and the three final matches. The team recorded 56/65 at checkoff and loss, win, loss in the finals. The five points shown for each of the last two matches describe one live high-basket score in that match. There is no full scoreboard or control-mode breakdown in this record.

## Film log

The team recorded these views on 13 December. They predate the verified V12.4 installation. Use them to inspect motion and hardware. Match identity, operator mode, controller build and competition points cannot be inferred from them.

| File in media/finals | Team camera roll | Treatment |
| --- | --- | --- |
| r6.jpg | 1986 | Final chassis, reduced to 960 × 1280 |
| high.mp4 | 1984 | Opening 24.3 seconds, side view |
| overhead.mp4 | 1972 | Opening 32.9 seconds, top edge cropped |
| jaws.mp4 | 1983 | Opening 9.3 seconds |
| floor.mp4 | 1951 | 3–24 seconds |
| wheels.mp4 | 1976 | 4–16 seconds |

Clips play at normal speed with the sound and capture metadata removed. The separate [one-minute edit](story.json) retains the original English narration. Its batch testing refers to early December.

## Decisions and simulations

The [20-row extract](last-delivery.csv) records the first choice in the V12.4 host test at revision `695ec449`. Each trial starts loaded with a fresh 662 Hz reading. Positions use metres. The last three columns give the action, the elapsed time at selection and the estimated time needed for high delivery including the reserve. Clock values use milliseconds. The interactive field uses only those five positions and four initial times. Its comparison subtracts the 60 ms to the first decision. Time budget is distinct from elapsed time to an actual score.

The 6 December three-cube comparison used 300 paired starts. The 24-game learning experiment at `6bdcb204` compared policies on the earlier `1847e348` baseline. The separate four-game traffic comparison used one fixed carry angle. These results describe different simulations. None measures V12.4 competition win rate.

[Competition code map](../library.html#competition-sources) · [Decision exhibit](../index.html#decision) · [Simulation comparisons](../simulation.html#three-timeline)
