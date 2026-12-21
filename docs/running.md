# Running tests

```sh
xct                               # every run on its Macs and simulators
xct --run ui --device ipad        # some runs, some devices, physical ones included; repeat for more
xct --run tv --physical           # also on the physical devices of the chosen runs
xct Login Checkout/testPays       # only the tests whose Target/Suite/test() contains one of these
xct --pass-with-no-tests Login    # exit 0 when no test matches
xct --reporter verbose            # a line per test as it finishes, instead of a line per suite
xct --reporter minimal            # only what failed, how to run it again and the counts: no live lines, no durations
xct --reporter agent              # the same as minimal, under the name vitest gives it for AI coding agents
xct --reporter json               # one JSON document of every run, in .xct/json/output.json
xct --reporter default --reporter junit --output-file junit=reports/junit.xml   # the report, and JUnit XML in a file
xct --reporter github-actions     # each failure as a GitHub Actions annotation; added on GitHub Actions on its own
xct -u                            # rewrite the snapshots that do not match their reference (swift-snapshot-testing)
xct --bail 1                      # stop once this many tests failed; no later run starts
xct --retry 2                     # run a failed test again up to 2 times, instead of each run's retry
xct --repeat 5                    # run each test up to 5 times, stopping it at its first failure, to find flaky ones
xct --iterations 3                # run the whole choice 3 times over, each pass with its own logs
xct --last-failed                 # only the tests that failed last time, on the devices where they failed
xct --coverage                    # measure line coverage of every run, also of the runs whose coverage is off
xct list --run unit Login         # build each run once, on its first device, and print [run · device] and each test's identifier
xct list --json=tests.json        # the same as JSON, as vitest list writes it; bare --json prints it
xct doctor                        # check xct.config.ts and that this Mac has what it names; builds, boots and creates nothing
xct init                          # ask which projects, schemes and devices to test, write xct.config.ts here, then check it
xct sim iphone                    # the screen of a simulator device, a few times a second, in this terminal
xct skill setup                   # teach the coding agents on this Mac to use xct; status, remove and show too
xct -- -parallel-testing-enabled NO   # anything after -- goes to xcodebuild
xct -- -derivedDataPath /tmp/dd   # build there instead of xct's own build folder; also from a run's xcodebuildArgs
xct --help                        # every flag
```

## Report

Each suite gets a line when its run ends: `✓` or `×`, the run and device, the counts and the duration. Under a failed
suite come its failed tests, and under a passing one its slow tests, those over the run's `slowTestThreshold`. Then
every failure with its message, the line it failed on and what Xcode attached to it, and a hint under the failures xct
recognises: a test over its time allowance, the Keychain without a host app, a snapshot that does not match or was not
recorded on CI, a test runner that exited, a device xcodebuild cannot find; the log of the run; and the counts of all
runs: passed, failed, flaky, skipped and the duration split into build and tests.

The report is the one the command line names, the same for a person and for an AI coding agent: unlike vitest, xct
reads no variable that says an agent runs it. An agent that wants only the failures names `--reporter agent`.

## Reports for machines

`--reporter` can be repeated; each reporter gets every run. `json` and `junit` write one document once all runs are
done, as vitest writes them, with a run on its device in place of a test file: to `.xct/json/output.json` and
`.xct/junit/output.xml` next to `xct.config.ts` (add `.xct/` to `.gitignore`), or to the file `--output-file
json=<path>` or `junit=<path>` names, creating its folder; then they say where they wrote.

- `json`: vitest's counts (`numTotalTests`, `numFailedTests`, …), `success` when every run passed, and `testResults`:
  a run each, with an `assertionResults` entry per test (`ancestorTitles` are its target and suites, `duration` in
  milliseconds). What vitest has no field for is in `meta`: of a test, its issues with `file`, `line`, `column` and the
  `hint` xct has for them, its failed attempts and attachments; of a run, its scheme, destination, iteration, outcome,
  errors no test owns, snapshots, coverage and log.
- `junit`: a `testsuite` per run and device, a `testcase` per test named `Target > Suite > test()` with its `failure`
  or `skipped`, and a `testcase` named by the run with a `failure` per error no test owns.

`github-actions` writes each failure of a failed test, and each error no test owns, as an `::error` workflow command
once all runs are done, so GitHub shows it on its line of the pull request: titled `[run · device] Target > Suite >
test()`, its path relative to `GITHUB_WORKSPACE`, the hint xct has for it after the message. When `GITHUB_STEP_SUMMARY`
is set, it also appends the job summary GitHub shows on the page of the job: the runs and tests that failed and passed,
and the flaky tests of each run, linked to where they first failed. As vitest does, xct adds it to `default` when
`GITHUB_ACTIONS` is `true` and the command line names no reporter.

## Snapshots

xct tells swift-snapshot-testing what to record through `SNAPSHOT_TESTING_RECORD`, over the value a run's
`testEnvironment` gives: `failed` with `-u`, which rewrites the references that do not match and writes the missing
ones; `never` on CI (`CI` set to anything but empty, `false` or `0`), as vitest writes no snapshots there. Otherwise the
library writes only the missing references. A test whose only failures are snapshots the library recorded counts as
passed. The report lists each snapshot written (`+`, with its reference) and updated (`~`), and the Snapshots line
under Tests counts the snapshots failed, written and updated.

## Several devices at once

Devices test at once, each in its own lane, and a lane makes its device's runs in the order of the configuration. The
builds of one xct take turns, since xcodebuild already uses every core; the tests overlap. Simulators stay booted
between the runs of one xct and go down when it ends; watch mode keeps them up.

## Watch mode

`xct watch` runs the chosen tests, then again on every file change. Between runs it waits for a key:

- `a`: every chosen test;
- `f`: only the tests that failed;
- `u`: again, rewriting the snapshots that do not match;
- `q`: quit.

## Simulator screens and Rex

`xct sim <device>` draws the screen of the device's simulator in the Kitty graphics protocol, which Kitty, Ghostty and
[Rex](https://www.superlogical.com/rex) draw, whole and centered in the terminal: the simulator an xct tests on, and a
waiting line while none is booted. A run with workers tests on several copies: `--worker 2` shows the second.

In Rex, `xct watch` opens a pane next to itself with `xct sim` for each simulator it tests on, one per worker, and closes
them when it quits.

On a terminal, xct tells the state of its runs to the tab in the
[Program Status Protocol](https://www.superlogical.com/rex/docs/build/program-status.md) (OSC 7501), which Rex shows:
working while a run starts, builds and finishes its tests, with the counts so far, then done, error, or idle after
Ctrl-C. With several devices each device has its own record, named like the device, and the end of all runs sets the
tab's own. Terminals that do not know the sequence ignore it; nothing is written into a pipe, a file, or with
`TERM=dumb`.

## Ctrl-C

The first Ctrl-C stops xcodebuild the way Xcode does, reports what ran and exits with 130; xcodebuild can take up to
about 30 seconds to cancel its test session. A second Ctrl-C quits at once. `xct init` and `xct doctor` run no tests:
the first Ctrl-C quits them at once, and Ctrl-C at a question of `xct init` leaves no `xct.config.ts`.

## Bail

`--bail <number>` stops every run once that many tests failed, and no later run starts, as vitest does. A retried test
counts once its last allowed attempt failed. A run it stops before any of its tests failed, or keeps from starting, is
marked `↓` and `Cancelled by --bail`. The test a stop kills, with `--bail` or Ctrl-C, counts as skipped, as vitest
skips the tests a cancelled run does not finish.

## Skill for coding agents

`xct skill setup` installs the skill xct carries, which teaches a coding agent to write `xct.config.ts` and to run and
read the tests, into every agent it finds on this Mac by its configuration directory or its command: into
`$CLAUDE_CONFIG_DIR/skills` or `~/.claude/skills` for Claude Code, into `~/.agents/skills` for Codex, OpenCode and Pi,
and into `~/.agents/skills` when it finds none. `--agent claude`, `codex`, `opencode` or `pi` names the agents instead.
Run again after updating xct, it updates what an older xct installed; a skill named xct that xct did not install is left
alone, with exit status 1, unless `--force`. `xct skill status` tells each agent's skill as missing, current, outdated
or foreign, `xct skill remove` removes only what xct installed, and `xct skill show` prints the skill.

## Exit status

- `0`: every test passed.
- `1`: a test failed (`--bail` included), no test matched the filters, the command line is wrong, or `xct skill setup`
  left alone a skill named xct that xct did not install.
- `2`: the build failed.
- `74`: a file could not be written, a full disk the usual reason, and xct names it and why: a log or another file of
  a run, which stops every run and the xcodebuild it started, the json or junit report once the runs ended, or a skill
  file of `xct skill`.
- `78`: the configuration is wrong, or this Mac lacks what it names; `xct doctor` says what.
- `130`: interrupted with Ctrl-C.

With several runs or devices the worst status wins.
