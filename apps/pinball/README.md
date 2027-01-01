# Pinball

A pinball machine in WebXR, and the first step towards designing your own: the machine is a drawing
in data, and the physics and the scene are both built from it. There are five drawings so far, the
Crown, Delta, Cascade, Summit and Nova tables, and five themes, any of which goes on any table.

It is built on `justdom-signal` for reactivity, `justdom-three` for the reactive three.js renderer
and the panels projected into the scene, and `@dimforge/rapier3d` for the physics.

```
rush build --to pinball
cd apps/pinball && npm run dev
```

Open the printed URL. On a laptop the page shows the table from where a player's head would be and
the keys play it. In a headset browser press **Start AR** to stand at the cabinet in passthrough, or
VR where there is no passthrough. `?emulator` installs the [iwer](https://github.com/felixtrz/iwer)
Quest 3 emulator in an ordinary browser, with its dev UI; `?emulator=bare` is the same without the
dev UI and with the `XRDevice` on `window.xrDevice` for a script to drive. The emulator replaces
`navigator.xr`, so do not use it on a real headset. `?touch` plays it on a phone instead: the same
emulator without its panels, and `justdom-xr`'s touch layer in front of it, where a drag turns the
head, a tap points the right controller and pulls its trigger, a hold and then a drag carries what
the finger landed on, and a long press is a press of the grip. `?emulator` on a phone gives the
touch layer too. The keys are buttons along the bottom, ◀, Left, Plunger, ▲, Right and ▶, held as
the keys are, and the arrows nudge the table; a tap on the scene is the right trigger, which presses
what it lands on and otherwise flips the right flipper. Without `?touch` a phone plays the page
itself, with a finger on the buttons at the foot of the table. Each button takes a finger of its
own, so one flipper can be held while the other flips.

## Playing

The app opens on the menu. Choose a table and a theme, press **Play** and pull the plunger: hold it
and let go. No two full pulls are quite as strong, so the ball does not always come in the same way.
A short pull does not get the ball to the top of the lane, and it rolls back down for another go.
The flippers are the two triggers, the left hand's for the left flipper, and the plunger is either
grip. Three balls to a game; a ball through the gap between the flippers is lost. Pop bumpers score
100, the posts and the slingshots 10 each, and a climb to a deck and the loop over the Summit
table's 500 each. A stand-up target scores 50 and lights up, and the last one of its bank to light
scores 1000 more. Coins and drones turn up on the playfield while a ball is in play: rolling over a
coin scores 200, and hitting a drone destroys it for 500 (_Coins and drones_ below).

A **nudge** shoves the cabinet to the left, to the right or up the table, and the ball goes with it:
enough to bring a ball coming down the middle onto a flipper, if it is given in time. Nudge too
often and the table **tilts**. The odd nudge is free, a second one soon after gets a warning on the
backglass, and a third within a second or so tilts it. The flippers then hang dead and nothing
scores until the ball drains, and the playfield goes dark. A nudge does nothing while the ball waits
for the plunger.

| Input               | What it does                                                              |
| ------------------- | ------------------------------------------------------------------------- |
| Trigger, each hand  | That side's flipper, while held, or the button its ray is on              |
| Grip, either hand   | Pull the plunger; let go to shoot                                         |
| A or X              | New game, or carry on with a paused one                                   |
| B or Y              | The menu, which pauses the game                                           |
| A thumbstick        | Flicked left, right or forward: a nudge that way                          |
| Shift keys, Z and / | The flippers, on a keyboard                                               |
| Space               | The plunger, on a keyboard                                                |
| X, B and .          | A nudge left, up and right, on a keyboard                                 |
| Enter or N          | New game or carry on, on a keyboard                                       |
| Esc or P            | The menu, on a keyboard                                                   |
| The deck            | The flippers, the plunger and the nudges, for a mouse, a finger or a hand |
| ☰, up by the score | The menu, for a ray, a mouse or a finger                                  |

The playfield's lamps follow the ball. Arrows light as it runs past them, and a ring round a bumper
or a post flashes when it is hit. In a game there are two things to light. Each bumper hit lights a
letter of the theme's word, such as COMET, and the fifth sets off a wave of light up the table. A
table with top lanes latches each lane the ball rolls over, a flipper moves the lit lanes one lane
towards its side, and all of them lit makes the bumpers glow until the ball drains. The drain clears
both, puts the targets out and dims the table for a moment, and so does a new game, started mid-ball
or not. While no ball is in play, the lamps run a slow wave.

The backglass stands past the far end of the table with the table's name, the score, a lamp for each
ball of the game (red for the one being played, amber for those to come), and a line saying what the
machine is waiting for, or that it is about to tilt, or has. **☰**, the menu's button, hangs beside
it while a ball is being played. The **deck** is the strip of buttons on the cabinet's near edge, in
one row: both flippers, the plunger with its charge along the foot of it, and an arrow for each way
to nudge. A phone has no keys, so the deck is how it plays the page. In a session the deck is put
away, since the controllers do all that it does, unless the player's bare hands are tracked: a hand
has no grip to pull the plunger with (`input/deck.ts`). A trigger pulled, or a hand pinched, with
the ray on one of these buttons, or on ☰, presses that button and does not move the hand's own
flipper.

## The menu

The menu floats in front of the table whenever no game is being played. In a headset it can be moved
by its edges, and B or Y brings it back to its place. It has three tabs:

- **Play** is the start screen: a card for each table, three to a row, with a picture drawn from the
  table's own data, a button for each theme, and **Play**. Choosing a card or a theme changes the
  table in front of you at once, and the cards' pictures wear the chosen theme. Two rows of cards
  fit; with more, the rows scroll, pulled by hand or by the arrows that then stand beside them. With
  a game on, the tab is **Game**: the score, **Resume**, **Restart** and **End game**. After the
  last ball it is the final score, **Play again** and **Choose a table**.
- **Settings** has **Ball speed**, from half speed to one and a half, and **Wall bounce**, how much
  of its speed the ball keeps off a wall, from none, where it stays against the wall, to all of it;
  **Volume** and **Rumble**, each from nothing to full in tenths, both starting at full;
  **Shading**, how dark the parts shade the table, from none to twice what the theme asks for; and
  **Glass**, how much the glass over the table reflects, which starts halfway and at nothing takes
  the glass away. Press or drag along a track, or press the steps at its ends. Under them are two
  switches, **Coins** and **Drones**, both on to start with. Each one turned off keeps its own kind
  off the table. A setting takes effect as it moves, on a paused game too, and lasts the session. In
  a headset there are two switches more: **Show my room**, for the passthrough behind the table, and
  **Frame rate**, for the readout, which starts off.
- **How to play** lists the controls.

Opening the menu in a game pauses it. The ball, its tail, the flippers and the lamps stand still,
and go on from there afterwards. Whatever was held is let go, so a plunger being pulled loses its
charge and does not shoot. The **×** in the menu's corner closes it and goes back to the game from
any tab; with no game on it is not there. `game/menu.ts` has the rules, and `menu.test.ts` runs
them. In a headset the menu also has **Leave**, which ends the session.

The emulator's dev UI drives its controllers from WASD, the arrows and Q/E/R, which is why none of
the keys above are among them.

## The machine as data

`src/machine/types.ts` is the whole of what a machine is: a flat drawing in centimetres, `x` across
the playfield with 0 in the middle and `y` up it from the drain at 0, with the ball and the slope as
numbers beside it. Everything that stands on the playfield is a shape in that drawing and the
numbers the physics and the scoring need:

| Part            | What it is                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------- |
| `walls`         | Straight runs between two points. `arc()` in `geometry.ts` draws a curve as a chain of them.       |
| `bumpers`       | Round. Kick the ball away on contact at `kick` cm/s and score.                                     |
| `posts`         | Round rubber. Bouncy, and score a little.                                                          |
| `slingshots`    | A triangle of rubber by its three corners. The face from `from` to `to` kicks and scores.          |
| `standUps`      | An upright target by its face's two ends. Scores, and lights as one of its `bank`.                 |
| `rails`         | A steel rod at the height of the ball's middle, bent along a list of points. Guides only.          |
| `gates`         | A one-way flap between two points. The ball passes the way `pass` points and is stopped the other. |
| `tracks`        | A raised rail: rods that carry the ball along points with a height, and score at the far end.      |
| `decks`         | A second level: a flat plate over the playfield, by its corners and its height.                    |
| `flippers`      | A pivot, a length, the radii of the two ends and the angles it rests at and swings to.             |
| `upperFlippers` | The flippers on a deck, each with the `side` whose button moves it.                                |
| `inserts`       | Lamps the drawing places itself. Only the bumpers' halos and the letters are then placed by rule.  |
| `plastics`      | Plates over the spaces walls close in, by their corners. The physics has none of them.             |
| `plunger`       | Where the ball waits, where the lane ends, and the fastest it can be shot.                         |

Nothing in it knows about three.js or Rapier. `physics/table.ts` builds the Rapier world from it and
`components/TableView.ts` builds the meshes from it, and both take their measurements from
`machine/geometry.ts`, the one place a wall becomes a box or a flipper a convex hull, so what the
ball meets is what is drawn. A theme dresses the same machine with printed art, lamps and colours
(_The themes_ below). A designer that lets the player draw a table writes a `Machine` and hands it
to the same three; that is the step this prototype is built to take next.

A bumper, a rail, a flap or a flipper can stand on a deck, and its `base` says how high that is; one
without stands on the playfield. `partHeight` is how tall the parts stand and `glassHeight` how high
the glass is, the same on a table of one level.

Every part is its own entry with the points a designer would drag: a bumper or a post by its centre,
a wall or a flap by its two ends, a slingshot by its three corners and a rail by its points, which a
designer can also add or take away. Nothing about a part is stored twice. Which way a slingshot
kicks is worked out from its corners (away from `back`, whichever order they run in), and a rail's
runs and joints from its points, so a corner or a point moved is the whole of an edit. A slingshot
whose corners are dragged into a line or onto each other is thinner than `MIN_SLINGSHOT_THICKNESS`
and so has no face; the physics and the scene both leave it out rather than fail to build the table.

`machine/frame.ts` is what every table shares: a playfield 52 cm by 106 cm under a 6.5 degree slope,
which is a real machine's size, with a half circle of wall at the far end, a plunger lane up the
right side behind a divider that stops short of the arc, two guide rails funnelling the lower
playfield onto the standard three inch flippers, each bent at its end to finish over its flipper's
pivot, and a slingshot above each flipper facing across the table. A guide that stopped short of the
pivot left a notch between its end and the pivot where a ball could rest; ending over the pivot, a
ball touching both is past the top of the pivot's round and rolls down the blade. A flap over the
lane's mouth lets a shot out and keeps the ball from coming back down the lane. A second flap hangs
from the arc, at each table's own place. It stops a launch, which would otherwise ride the whole arc
and come down the left side to the flipper every time, so that the ball drops into the table there.

A table adds its upper half to the frame:

- `machine/crown.ts` is **Crown**, the one the app opens on. A launch falls through three top lanes
  onto a triangle of bumpers. An orbit runs up each side. A shot up the left one lifts the flap and
  goes on round to the right, and a shot up the right one is stopped by it and falls into the lanes.
- `machine/delta.ts` is **Delta**. Four kites, each four walls, leave five channels up the middle of
  the table, with four bumpers behind them. A post on a kite's lower tip sends a shot that misses
  its channel off to a side, and one on the upper tip keeps a ball from balancing there.
- `machine/cascade.ts` is **Cascade**. The ball tumbles down through sixteen posts in staggered rows
  onto a large bumper and a small one. The left side has an orbit's rail and the right a thin third
  slingshot, the kicker, on the lane's divider, which sends a ball coming down that side back across
  the table. Its top is a shallow ramp off the divider, so a ball running down the divider is
  steered onto the face. A square top, tried first, met that ball with a corner and threw it back up
  the table.
- `machine/summit.ts` is **Summit**, on two levels. A raised rail, the climb, goes up to a clear
  deck 7 cm over the top of the playfield. Its mouth stands where most of the left flipper's shots
  go, between rails that spread to bring in the ones that are off, and a shot too weak for it rolls
  back out. The deck has three bumpers, a loop over its top that scores ridden either way, and two
  small flippers that move with the playfield's. A flap shuts behind a ball that has rolled clear of
  the climb, so the way off the deck is between those flippers, where a second raised rail takes the
  ball down to the left inlane and back to the flipper that shoots at the climb. A rail runs along
  both sides of the climb on the playfield up to a rubber post, since a ball could otherwise roll
  into the wedge under it and stay there, and the posts under the deck are its legs.

- `machine/nova.ts` is **Nova**, drawn after a painted concept of a table and a flat map of its
  parts. It is 9 cm longer than the others and has walls of its own instead of the frame's. A launch
  falls through three top lanes onto four bumpers. There is an orbit up each side, and between the
  left one and the bumpers a climb to a small deck, where the ball turns round the end of a rail
  into a wire track that carries it back over the climb and down in the middle, turned towards the
  right flipper. Seventeen stand-up targets stand in five banks round the table, and beside each
  inlane is an outlane that drains. The lamps are where the concept has them. The header of the file
  says what was changed from the concept for the ball's sake.

`machine.test.ts` checks every table as a drawing: everything on the playfield, the drain between
the flipper tips wider than the ball, the lane wider than the ball with a floor under the plunger,
each slingshot facing across the table with room for a ball between it and the guide under it, each
guide ending over its flipper's pivot and clear of the blade's whole swing, and the top lanes and
the orbits wider than the ball. On a table with a deck it also checks that the ball fits under the
deck and under every track that is not closed off, that no rod or hoop reaches into the ball's way
along a track, that a track has no dip for the ball to rest in, and that its rods and hoops stay
under the glass. `table.test.ts` checks each under Rapier: full pulls of nine strengths across the
plunger's spread all leave the lane, never come back into it and, left alone, drain; they take at
least four paths between them; and a ball put down anywhere it can get to drains, so nowhere holds
it. Move a part and run it again, since a ball can come to rest in places a drawing does not show,
such as on the bare end of two walls.

`src/test/demo.ts` is the tests' own table, which the menu does not list. It is the frame with a
plain upper half and no flaps, for the tests of one part or one rule.

`machine/tables.ts` lists the tables by the id the settings name them by, in the order the menu
lists them.

## The physics

The world is Rapier's, in centimetres, with the drawing laid flat: the slope is in gravity, which
leans down the table by the machine's `tilt`, rather than in the geometry. That is the same ball on
the same table as building it tilted, and far simpler to author against; the scene tilts what it
draws by the same angle. `lengthUnit` tells Rapier the world is in centimetres, so its tolerances,
set for metres, come out a hundredth of what they would.

Only the ball is dynamic, with CCD on. The flippers are kinematic bodies posed by angle every step,
rising at 3000 degrees a second and falling at 1200, so Rapier works their speed into the contact
and a flipped ball leaves at about three and a half metres a second. Everything else is fixed: the
walls as boxes, the bumpers and posts as cylinders, the slingshots as the convex hull of their
corners from the playfield to the glass, each run of a rail as a capsule whose round ends make the
joints, the flaps as thin boxes, the flippers' blades as the convex hull of two circles at the pivot
and the tip, and a glass over the lot. A rail's rod is level with the ball's middle, so nothing
passes under it, and nothing passes over it while the glass is lower than three ball radii and the
rod's radius, which `machine.test.ts` holds every table to. The pins a rail stands on are drawn
thinner than the rod and under it, where a ball never reaches, so the physics leaves them out. The
step is 1/240 s: a flipper tip crosses about a centimetre in one of those at full swing, well under
the ball, where 120 Hz left it jumping two.

A raised rail (`tracks`) is the one part whose contacts are not Rapier's. A track as a chain of
capsules, tried first, stopped a full shot halfway up. Rapier takes the end of the next rod along
for something in the way, and the faster the ball the harder that end knocks it about. So a ball
that crosses a track's end inwards, between the rods, is taken out of the contacts and rolled along
the track's curve by the table: gravity pulls it along the curve as it pulls a rolling ball, five
sevenths of what it would a sliding one, and past either end it goes back to Rapier with the speed
it has. The rods are drawn round that curve so that the ball touches the two under it. Out at the
last point after going in at the first is a hit of kind `track`, which scores and rings, and so is
the other way through a track that is `bothWays`.

The glass over a deck is as high over it as a one-level table's is over the playfield, which is high
enough for a ball that hops off a flipper to clear a wall or a rail down on the playfield. So a
table with a deck has a second glass at the height of the playfield's parts, the cover. It is there
to a ball that has come down under it, and lets go of the ball when it goes into a track. The header
of `physics/table.ts` has the rules for both.

A nudge (`Table.nudge`) adds to the ball's velocity, all at once, 40 cm/s to a side or 50 up the
table. The parts do not move: a real shove carries along only a ball that is touching something, and
most nudges would then do nothing. A ball in a track is held between its rods, and a nudge does not
move it. The scene does move, half a centimetre the way of the shove and back (`shake.ts`).

How much of its speed the ball keeps off a surface is the surface's to say. The ball has no
restitution of its own, and every surface takes the higher of the two, so a bumper gives back 0.35,
a flipper 0.375, a rubber post and a slingshot's sides 0.9, a steel rail and a flap 0.2, the
playfield and the glass 0.175, and a wall whatever the Wall bounce setting says. It sets the walls
and nothing else, the rails included: from nothing at all, where a ball stays against the wall and
slides along it, to everything, in steps of 2.5%. It starts at 17.5%, a wall giving back 0.175.
Every one of those is what the ball got from that surface before the walls could be turned. The ball
has to carry none for that setting to reach the dead end: with a restitution of its own in the mix,
no wall could take the ball below it, and the wall test says so.

The Ball speed setting runs the table's clock faster or slower than the page's, from half speed to
one and a half: the ball and the flippers' swing go together, as a film does, while the plunger's
charge and its rod stay on the player's own clock. A frame still steps at most a tenth of a second
of the table's time.

A stand-up target is a fixed box that gives back 0.45 of the ball's speed and is reported like a
post. Which targets are lit is the game's, not the physics': `game/Banks.ts` lights a target that is
hit, pays the bonus for the last of a bank, flashes the bank and puts it out. A tilt puts them all
out.

A pop bumper's kick is applied as the hit is reported: the ball's speed across the line from the
bumper's centre is kept and the speed along it is set to `kick`, outward. A slingshot's kick is the
same, square to its face, and the face is the only side that kicks. A contact between the ball and a
slingshot lasts from when Rapier reports it started to when it reports it stopped, and every step of
it asks whether the ball is on the face's outer side and between its two ends. So a ball that lands
on a corner and rolls onto the face is kicked as it gets there. A contact kicks at most once; a ball
held against the face is not kicked again until it has left and touched anew, or been put down with
`dropBall`, which ends every slingshot's contact with the rest of Rapier's pairs and re-arms its
kick. In front of the face also means no further off it than half a centimetre past touching, judged
where the ball was as the step started. Rapier finds a step's contacts there before it moves the
ball, so a fast ball is judged where it met the face, and a contact Rapier failed to end cannot kick
a ball from afar. A ball leaving a corner across the front of the face is kicked when Rapier still
has the corner's contact after a step that started with the ball within that half centimetre, as if
it had touched the face, and is not kicked otherwise. Which of the two happens turns on the throw
rather than simply on its speed. A ball touching the slingshot anywhere but the face meets plain
rubber, and nothing scores. A flap is a box that is there or not. Before each step the table asks
where the ball is. While the ball is clear of the flap, the flap is shut to a ball on the side
`pass` points to and open to one on the other. While it is partway through or against the flap, the
flap stays as it was. So a flap never shuts on a ball going through, which may still roll back, and
a ball can rest on a shut one. The header of `physics/table.ts` has the rules, and `table.test.ts` a
test for each. The drain is a line of the drawing rather than a sensor; a ball below it is reported
once, as it crosses.

A step also reports what the noises and the rumble need. Every meeting of the ball with a bumper, a
post, a flipper, a wall, a rail, a flap or a slingshot is a hit, with its `impact` and where the
ball was when it was reported. The `impact` is the normal impulse that one contact gave the ball,
divided by the ball's mass: the change it made to the ball's speed square to the part, the speed in
and the speed out together, in centimetres a second. Each contact is measured on its own, so a soft
touch in the same step as a hard one elsewhere stays soft. A flipper, a wall, a rail, a flap and a
slingshot's rubber score nothing. A slingshot's meeting is one of two kinds: `slingshot` when its
face kicks, and `slingshotSide` when the ball meets its rubber without a kick, on a side, a corner,
or the face before the ball is in front of it.

Rapier starts a contact when the ball comes within a few millimetres of a part, and the contact
pushes nothing until the ball arrives, which for a slow ball is several steps later. So a post,
wall, rail, flap, flipper or slingshot contact waits, and the `Hit` doc in `physics/table.ts` gives
the rules. It is reported on the step after it first pushes, with the larger impulse of the two
steps, which can be in the frame after the meeting. It waits for as long as the ball stays within
reach, and is dropped with no hit if the ball leaves reach without pushing. Putting the ball
somewhere by hand (`dropBall`, `placeBall`) ends every wait with no hit and remakes the ball's
collider, which ends Rapier's pairs too, so the next step starts a pair with whatever the ball is
then within reach of and it is heard as on a fresh table. A bumper is reported on the step its
contact starts, and a slingshot on the step its face kicks, since that is when each kicks and
scores, and neither has an `impact`. A slingshot's kick ends its waiting rubber contact, so a kick
is one hit and not a kick and a thud. A ball resting on a flipper as it swings up never meets it
afresh, so every swing up, whether it starts from rest or partway down, reports a flipper hit on its
first step that finds the ball on the blade, once a swing. A flipper contact that starts, or a
flipper hit reported any other way, during the swing counts as that strike, and a swing's own report
ends the flipper's waiting contacts, so one flip is one hit. The result also says which way each
flipper set off since the last frame (`up` when its button went down, `down` when it came up) and
the strength of a shot `launch` fired.

`physics/table.test.ts` runs the real world and makes the claims the game stands on: a full pull
gets out of the lane, over the arc and, with the flippers down, into the drain; a tap rolls back
into the lane; a ball on a flipper at rest rolls off its tip and drains, and flipped the moment it
lands climbs past 40 cm up the table; a bumper reports its hit with its score and kicks the ball
clear; a slingshot's face kicks a ball square to it at `kick` and scores, a ball that lands on its
corner and rolls onto the face included, and one thrown square into it as fast as 600 cm/s, while
one thrown off a corner across the front of the face at 300 cm/s or more is not kicked, a ball
kicked once is kicked again when it comes back, one that touched a corner and left is not kicked
passing the face, a ball put back against the face it has just kicked is kicked, and its other sides
do neither but report the rubber met, while a kick reports no rubber; a slingshot dragged flat is
left out and a ball passes where it was; a ball set down in the notch where a guide's end meets its
flipper's pivot rolls off it and drains; a ball thrown at a rail stays on its side and is reported
as a rail hit, harder the faster it came, and one in the orbit is carried down it; a full pull gets
past the orbit rail's top end; half the speed rolls a ball a quarter as far and one and a half times
it more than twice as far; and a ball thrown at a wall with no bounce stays against it where one
with full bounce sends it back. Under vitest the Rapier package is transformed whole
(`server.deps.inline`), because loading its glue once through Vite and once through node gave the
wasm a callback it could not find; the comment in `vite.config.mts` says more.

## The themes

A theme is what the player sees of a table apart from its shape: the art printed on the playfield,
the word its letters spell and their lettering, the colours of the lamps, of every part and of the
room, and the ball's tail (`Theme` in `style/types.ts`). There are five, in `style/themes.ts`:
**Comet**, a night sky with a comet; **Coral**, a reef in flat bays of blue and sand; **Ember**,
black basalt over molten rock; **Tulip**, flower rows and a mill in the blue and white of Delft
tiles; and **Orbit**, a painted sky of planets and nebulae. Choosing Nova puts it in Orbit, whose
pictures are cut from the concept Nova was drawn after (`chooseTable` in `settings.ts`), and the
player can then choose any other. `dress(machine, theme)` in the same file makes a table's decor,
which the views draw from. The physics never sees any of it.

A theme's art is drawn for no table in particular. `Theme.paint` gets the slab, the lamps and the
middle and reach of the bumpers, and paints the field from those, and `style/print.ts` prints the
rest over it, the same in every theme but for the colours: the shade where the ball cannot go, the
word, the machine's numbers and the unlit lamps. An SVG drawn as an image cannot load a font, so
Coral, Ember and Tulip carry the outlines of their five letters, taken from Lilita One, Bungee and
Chango, which are all under the SIL Open Font License. Comet uses fonts the system has.

The lamps and the print are the playfield's. What stands on a deck has no halo, and a ball on a deck
or in a track lights nothing under it (`raised` in `style/lights.ts`), though its glow and its tail
go up with it. A deck is drawn clear, in the theme's own tint (`parts.deck`), so what is under it
shows.

The lamps are in the same places in every theme. `style/lamps.ts` places each by rule from where the
parts stand, so a machine edited part by part is dressed again by calling `dress` again, and its
header lists the rules. A machine with `inserts` has those instead, and only the bumpers' halos and
the letters by rule. Otherwise a halo goes round every bumper and post. An arrow goes in every
channel beside a rail that is not much wider than the ball, pointing down the slope, which puts
arrows down an orbit and the inlanes. A round rollover goes between two short rails, which is a top
lane. The plunger lane gets arrows, and the letters, a star and arrows go down the middle line where
they fit.

Orbit's field is a picture, `Theme.picture`, which goes under the theme's SVG. An SVG drawn as an
image cannot load a file, so the scene draws the picture to the canvas first, and the menu's cards
have a small one of 4 kB inlined in theirs. A picture keeps its shape and lines up with the slab at
the near end, so a table shorter than Nova loses the picture's far end. `Theme.faces` is a second
file, with the pictures on the bumpers' caps and the slingshots, and gives each bumper's halo the
colour of its cap (`components/faces.ts`). The plastics are printed with the picture too, or in the
walls' colour in a theme without one. The files are in `style/orbit/`.

A pale theme needs less light than a dark one for its colours to show, so a theme says how brightly
its room is lit (`light`), and whether the ball's tail is light added to the field or ink laid over
it (`Tail.blend`), since a pale field cannot be lit much further. It also says how dark the parts'
shade is drawn (`occlusion`).

The rules stand on `style/field.ts`, a grid over the slab half a centimetre apart that records how
far each cell is from the nearest part, up to 8 cm, and floods out from the plunger to find where
the ball's middle can get to. The flood stops at the flippers' tips at rest, since a ball below them
is draining. The art shades what the ball cannot reach, so a new layout gets a field of its own
shape, and leaves the flippers' swing unshaded. `cabinet.ts` builds a table's decor in a theme the
first time it is asked for and keeps it, so switching back costs none of it.

The art is an SVG document over the slab with every lamp printed unlit. `TableView` draws it once
into a texture on the slab's top. `components/LampsView.ts` lights the lamps over it, one instanced
mesh per lamp shape cut from the same outlines as the print (`style/shapes.ts`), and one more for a
glow round each lamp. Each instance's colour is the lamp's lit colour times its level, added to the
print. A soft light under the ball follows it, and the ball has a tail in the theme's colour, a
ribbon over its last 16 frames that tapers to nothing and grows stronger with the ball's speed.
`style/trail.ts` writes the ribbon, and `cabinet.ts` starts it again when the table reports the ball
put somewhere by hand rather than rolled there. Each frame only those colours, the glow's place and
the ribbon's points change.

The parts shade the playfield round them. `style/occlusion.ts` works out how much of the open space
over the playfield each place on it is hidden from, by the walls, bumpers, posts, slingshots and
rails beside it and by a deck or a track over it, with a formula for each kind of part. `TableView`
does this over a table's first frames, about 2 ms in each, when a table is first shown, and lays the
result over the art in the same texture, so it adds nothing to a frame after that. A table's map is
kept, and serves every theme. The standing parts are darker at the foot by a colour at each vertex
(`components/shade.ts`). The flippers and the ball move, so each carries a small shade of its own: a
flipper's turns with it, and the ball's spreads and fades as the ball rises, onto the deck when it
is over one. A flap has none. The Shading setting multiplies the theme's `occlusion`, and
`TableView` draws every shade again when it moves, over a copy of the art it keeps without one.

The glass is drawn too, over all of it, for what it reflects (`components/Glass.ts`). The room the
ball reflects is a blurred picture taken from one point, which off a flat pane is a haze with no
depth. So the glass's shader has a ceiling of its own, with two rows of lamps, and follows each
pixel's line of sight off the pane to it. The lamps therefore lie deep behind the glass and slide
over the table as the head moves. Their reflections run up the two sides of the table and leave the
middle clear. The pane is one quad with no texture and no second render of the scene. The Glass
setting scales the reflection, and at its default the pane reflects what glass does.

The plunger is drawn too (`components/PlungerView.ts`): a steel rod with a spring round it, in line
with the ball, its tip through the lane's floor and its knob past the playfield's near edge. It has
no collider. The ball rests on the lane's floor, and the table shoots it. `plunger.ts` has the rules
for the rod. While the plunger is held the rod stands at the strength the shot would have, so a pull
starts with a quick draw to 45% and creeps back from there. A shot snaps it home, a little past and
back. A pull that ends with no shot lets it down gently, never past its rest, since the ball may be
there.

`style/lights.ts` sets the levels. Its header names the rules for each kind of lamp before the
cases: a pass lamp lights while the ball is over it and fades over half a second, a halo flashes on
a hit on its part, a lane latches, and a letter counts bumper hits. The ball put back by hand clears
the lanes, the letters and the lit bumpers. The drain and a new game both put it back, and the table
counts every time it is (`Table.placements`), so `cabinet.ts` sees a new game started mid-ball as
surely as a drain. The goals count only while the game is live. `cabinet.ts` feeds the lights the
step's hits, the flippers' moves, the ball's place, whether it was put back and whether the game is
live, and `lights.test.ts` runs the rules on their own.

## The rules

`game/Game.ts` is the game apart from the physics, and its header names its rules before its cases:
four phases, `off`, `ready`, `live` and `over`, and what New game, the plunger, a hit, the drain and
the flippers do in each. The plunger charges while it is held, over 1.2 s from 45% of full to full,
less a random share of up to 4% (`SHOT_SPREAD`), and works whenever the ball is in the lane, so a
ball that rolled back can be shot again without being spent; a ball gone from the lane by the
release is out of its reach, and nothing is shot. Scoring counts in `live` and nowhere else.

A nudge moves a live ball and is nothing while one waits for the plunger, which it could otherwise
shake out of the lane. Each makes the table sway by 0.4, and the sway dies down by 0.2 a second.
Past 0.45 the player is warned, and at 1 the table is tilted until the ball drains. On a tilted
table nothing scores, a nudge is nothing, and `game/controls.ts` lowers the flippers and keeps them
down, and every lamp on the playfield is out. The plunger still works, for a ball that rolled back
into the lane. The game reaches the table through `TableControls`, four methods, so `Game.test.ts`
runs the rules against a fake and `table.test.ts` runs the table against Rapier.

`cabinet.ts` joins them. Everything built from a machine and a theme, the table, the game, the
lights and the feedback, is one cabinet, and its loop, once a frame, charges the plunger by the time
passed, steps the table by the same, and hands the game what the table reports, and `feedback.ts`
the same for the noises and the rumble. `App.ts` derives the cabinet from the table and the theme
settings, so choosing another of either disposes one and builds the next. The settings, the sounds,
the menu, the panels, the keys and the controllers stay, and the panels read whichever cabinet
stands now. Every input, the keys, the controllers, the deck's buttons and ☰, speaks to one
`Actions` interface (`input/actions.ts`). The menu answers it, and hands the flippers and the
plunger on to the cabinet's `game/controls.ts` while it is closed. Every input names itself on a
hold, and the header there states the one rule for all of them: a flipper is up while anyone holds
it, and the plunger is held by the inputs holding the pull the game is charging, the first being the
one whose pull the game took, so two grips shoot on the last to open, a key let go while a grip is
closed shoots nothing, and a grip resting closed while the ball is out never blocks the keys. A hold
lost rather than let go, a key as the window loses focus, a controller that goes, a deck's button as
a session starts, a session that ends, drops its hold, and the last one dropped ends the charge
without a shot.

## Coins and drones

`game/Pickups.ts` puts coins and drones on the playfield at random during a game, and its header
names the rules. There are at most four coins and two drones at a time. A coin comes every 2 to 4
seconds while there is room for one and stays 15 seconds; a drone comes every 6 to 12 and stays 30,
and either blinks for its last three. Those counts run only while a ball is in play, so what is out
as a ball drains is still there for the next one, and a new game or the end of one clears them all.
On a tilted table they stand still too, and the ball rolls through what is out without meeting it.
The settings have a switch for each kind. Turning one off clears that kind from the table as the
game goes on, and leaves the other alone.

Neither is part of the machine's drawing, so every table has them without naming a place for them.
`style/field.ts`, which the lamps and the art go by, says where the ball can get to and how much
room there is, and a coin or a drone appears only where all of it fits, above the flippers, out of
the plunger lane, and away from the ball and the others. A drone flies to and fro along a line of up
to 6 cm each way, as far as there is room. They keep to the playfield, so the Summit table's deck
has none.

The physics gets them as `Target`s, circles with no collider. After each step the table asks which
live ones the ball overlaps, reports each as a hit and puts it out. A coin leaves the ball's path
alone, and a drone kicks the ball away as a bumper does, but more softly. A drone is gone at the
first touch, so a ball cannot come to rest on one. A ball on a deck or in a raised rail passes over
them. A coin picked up jumps and a drone that is hit flies apart, both under the glass.

## Sound and rumble

`feedback.ts` turns each frame's step result into noises and controller pulses, and is the one place
that says what each event sounds and feels like. The keys, the deck and the controllers therefore
all hear the same machine.

| Event                    | Heard                                    | Felt                                         |
| ------------------------ | ---------------------------------------- | -------------------------------------------- |
| A flipper goes up        | A clack at the playfield flipper's pivot | A click in the hand on that side             |
| A flipper goes down      | The same clack, softer                   | Nothing                                      |
| A flipper meets the ball | The ball's knock, as loud as the impact  | A strike in that side's hand, just as strong |
| A pop bumper             | The bumper's pop at the bumper           | A light thump in both hands                  |
| A slingshot kicks        | Its coil's snap at the face's middle     | A short, sharp thump in both hands           |
| A post                   | A rubber thud, as loud as the impact     | Nothing                                      |
| A slingshot's rubber     | The post's rubber thud, as loud          | Nothing                                      |
| A stand-up target        | The ball's knock, as loud as the impact  | Nothing                                      |
| A finished bank          | The coin's clear note, at the target     | A short thump in both hands                  |
| A wall                   | The ball's knock, as loud as the impact  | Nothing                                      |
| A raised rail's far end  | The ring of a rail                       | Nothing                                      |
| A rail or a flap         | A steel ring, as loud as the impact      | Nothing                                      |
| A coin                   | A clear note, rising                     | A tick in both hands                         |
| A drone                  | A crash, falling                         | A thump in both hands                        |
| The plunger's shot       | The spring's thump, by the shot          | A thump in both hands, by the shot           |
| The drain                | A long note falling away                 | A long low rumble in both hands              |
| A nudge                  | A dull thump at the table's middle       | A thump in both hands                        |
| A tilt                   | A harsh, low buzz                        | A long, hard buzz in both hands              |

A post, target, wall, rail, flap, flipper or slingshot rubber contact under `QUIET_IMPACT` (15
cm/s), such as the ball settling against the lane's floor, makes no noise and no pulse, and one of
`LOUD_IMPACT` (3 m/s) or more is at full. A pop bumper and a slingshot's face are coils that fire
whenever they are touched, so they sound and thump at full however lightly the ball came. The Volume
and Rumble settings multiply everything, and both are read as each sound or pulse plays. A hand
without motors, such as a tracked hand, feels nothing, and the page has no session, so it plays the
noises alone.

The noises in `sounds.ts` are written out in code with `@apendua/sound`'s `createSweepWaveform`, and
the ball's knock is that package's click. Each noise has a few `PositionalAudio` voices from the
package's `createVoices`. They sit in the table's own frame. A part's own noise (a flipper's coil, a
bumper, a slingshot's kick, the plunger) plays from that part, and a contact plays from where the
ball was on the step the hit was reported, just after it met the part. The listener rides the
camera. The pulses go through `justdom-three`'s `playHaptic` and `playHapticAll`, which know both of
the gamepad's actuator interfaces.

## Layout of the code

| Path                        | What it is                                                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `machine/types.ts`          | What a machine is, as data.                                                                                            |
| `machine/geometry.ts`       | The measurements the physics and the scene both take off a machine.                                                    |
| `machine/frame.ts`          | The frame every table shares: walls, lane, guides, slingshots, flippers and flaps.                                     |
| `machine/crown.ts`          | The Crown table, and beside it `delta.ts`, `cascade.ts`, `summit.ts` and `nova.ts`.                                    |
| `machine/tables.ts`         | The tables the menu offers, by id, and the one the app opens on.                                                       |
| `physics/table.ts`          | The machine under Rapier: the world, the ball, the flippers, the step.                                                 |
| `cabinet.ts`                | Everything built from one machine and theme, and the loop that runs it.                                                |
| `shake.ts`                  | How far a nudge has moved the cabinet, for the scene to draw.                                                          |
| `plunger.ts`                | How far back the plunger's rod stands, held, shot or let down, for the scene to draw.                                  |
| `game/controls.ts`          | What the inputs' holds do to the table and the game, by one stated rule.                                               |
| `game/Pickups.ts`           | The coins and drones that turn up during a game: when, where and for how long.                                         |
| `game/Banks.ts`             | The stand-up targets' banks: which are lit, and the bonus for a whole one.                                             |
| `game/menu.ts`              | When the menu is open, what pauses, and what each input does then.                                                     |
| `game/Game.ts`              | The rules: phases, balls, the plunger's charge, the score.                                                             |
| `input/`                    | The keys, the controllers, and the `Actions` they all drive.                                                           |
| `feedback.ts`               | What each event of a step sounds and feels like: the noises played and the controllers' pulses.                        |
| `sounds.ts`                 | The machine's noises, as waveforms, and the voices that play them on the table.                                        |
| `style/types.ts`            | What a theme is, and what it makes of a machine: its lamps and its printed art.                                        |
| `style/field.ts`            | Where a machine has room: each point's clearance to the parts, and where the ball can get to.                          |
| `style/themes.ts`           | The themes the menu offers, by id, and `dress`, which puts one on a machine.                                           |
| `style/comet.ts`            | The Comet theme, and beside it `coral.ts`, `ember.ts`, `tulip.ts` and `orbit.ts`: colours, lettering and field art.    |
| `style/lamps.ts`            | Where a table's lamps go.                                                                                              |
| `style/print.ts`            | The printed playfield: a theme's field art under the shade, the lettering and the unlit lamps.                         |
| `style/shapes.ts`           | The lamp shapes' outlines, which the art prints and the scene lights.                                                  |
| `style/lights.ts`           | The rules that set every lamp's level once a frame.                                                                    |
| `style/occlusion.ts`        | How much the parts shade the playfield, and the shades the flippers and the ball carry.                                |
| `style/preview.ts`          | A table's picture for the menu, from its machine and its art.                                                          |
| `style/trail.ts`            | The ball's tail: its last places as a tapering ribbon, brighter the faster it goes.                                    |
| `components/TableView.ts`   | The machine drawn, its art on the playfield, and the ball, the flippers and the flaps posed from the table each frame. |
| `components/LampsView.ts`   | The lamps lit over the art, the light under the ball and its tail.                                                     |
| `components/faces.ts`       | The tops of the caps and the slingshots, laid out for a theme's pictures.                                              |
| `components/shade.ts`       | The shade as three draws it: over the art, under a moving part, and at a standing part's foot.                         |
| `components/PlungerView.ts` | The plunger: its rod, spring and knob, moved each frame.                                                               |
| `components/Glass.ts`       | The glass over the table and what it reflects.                                                                         |
| `components/PickupsView.ts` | The coins and the drones, and what is seen of one as the ball meets it.                                                |
| `components/Backglass.ts`   | The score panel.                                                                                                       |
| `components/MenuButton.ts`  | The way to the menu, beside the backglass.                                                                             |
| `components/Deck.ts`        | The buttons on the cabinet's near edge.                                                                                |
| `components/Menu.ts`        | The menu: its tabs, one file each, `GameTab.ts`, `SettingsTab.ts` and `ControlsTab.ts`.                                |
| `components/Slider.ts`      | A setting: a track to press or drag along, and a step either way.                                                      |
| `components/sliderDrag.ts`  | A slider's arithmetic and its drag held per pointer, apart from the component so a test can run them.                  |
| `components/pointerHold.ts` | The deck's buttons held per pointer, apart from the component so a test can run the rule.                              |
| `components/styles.ts`      | The panels' dress.                                                                                                     |
| `placement.ts`              | Where the table, the panels and the page's camera stand.                                                               |
| `settings.ts`               | The settings, their ranges and where they start.                                                                       |
| `App.ts`                    | The scene: the cabinet built from the chosen machine and theme, the panels and the inputs.                             |

## Things worth picking up next

- **The designer.** The data model is there; what is missing is a way to draw into it: pull a part
  off a tray, put it on the playfield, move it, and save the drawing. `dress` takes whatever machine
  it is handed, so an edit only needs it called again.

- **More parts.** Targets that drop, rollover lanes and ramps, the last of which need the drawing to
  leave the plane.
- **The ball rolling.** A rumble under the ball that follows its speed, which is a loop rather than
  a note and so needs a voice of its own that the frame turns up and down.
- **Carrying the cabinet.** It stands where it is put; a grip on its sides could move it, as
  Castle's floor carries its board.
