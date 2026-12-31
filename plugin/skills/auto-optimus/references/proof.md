# What counts as a proof

Read it at step 3. Each rule comes from a wrong or weak result in a true trial.

## The promise

- Write down every promise of the row before you choose programs, and put a fault in for each one. In the
  trial, three tickets passed because the list came from the tests that were there: nobody asked for the
  promises "fail at high", "below the first group" and "finds hidden text in a reference file".
- "Done when" can name another document, such as a design or a mock. Read it, and make one item for
  each line that promises something. `ready` cannot see these lines, so say which document you used.
- A mock is a promise that a machine can check: what is open at the start, what one press does.
- A word for speed without a limit, such as "fast" or "at once", is a person item. Do not choose the limit yourself.
- Text after "Done when" that tells the history or the limits of old evidence is `background`.
- For a promise that a newer ticket changed, use `replaced`. Never write a pass for the old words.
- An item that a machine can decide, but not on this computer, has no result. The ticket is then
  incomplete. Do not call it a person item. Example: a container test where Docker is not allowed.
- Read the product code before you list the cases. For a stream, a process or a socket, write down each
  event and ask what happens when two of them change places.

## The cases

- A case that was tried and failed is `fail: `, never `open: `. In the trial, a page wrote a command that the
  script refused. It was listed as an open case, and the ticket passed.
- `open: ` is for a case that nobody tried. Ask then: is the promise still true when this case fails? If not,
  write `open-central: `, and the ticket needs a person.
- `n/a: ` is for a case that cannot occur. "Nobody tested it" and "no time" are `open: `.
- The numbers of the three runs decide, not the sentence beside them. "Removed the box, stayed green" is a
  fault that nobody caught: `faultRun` then has exit 0, and the test proves nothing.

## The fault

- A log proves only the code and the test file that it ran. In a check of this skill, three good logs closed a ticket after the
  product was broken, and a log of another test file with the same test name did the same. Use `run`, and make new logs after each change.
- First run the control: the same copy, the same command, no fault. If it fails, repair the copy.
- Undo each line of the fix by itself. Then ask of each line that the fix added: can it do harm? In the
  trial, a flush at the exit of a program lost the last message, and every test passed.
- Put the fault in a place that has an effect. A second layer or a default value can hide it. If the
  test still passes, find out which of the two it is, and write it down.
- The commit before the fix is a good control only when that commit has nothing else in it.
- A test must read the lines of the product. If it writes a line itself, for example an `export`, it
  cannot see that the product lost that line.
- A self-test cannot prove its own exit code. Start it from another program and read the code.
- To test the words of a skill, read the rule in its own section, and turn it into the opposite.
  A search for the same words in any place proves nothing.

## The old tests

- Look for a fixed wait. A test that waits 50 ms and then looks can pass because it looked too early.
- An old test can expect the wrong behaviour. When it disagrees with the ticket, the ticket decides.
  Name the test in the failure note.
- A self-test inside a product folder is a test. You can extend it, but change no product code.

## Red tests and long programs

- A new test that shows a product fault stays red in the repo, until the repair. Say so in the
  failure note, and write `fail` with the reason in the catalogue.
- After a failed item, still prove the other items when their programs are fast. It helps the repair.
- One catalogue row for many files has one result. When one ticket makes it red, name the test, so that
  the other tickets of that row can still pass on their own files.
- For a program that runs longer than 10 minutes, use the part for your item, if it has one. Say that
  it was a part. Do not write a pass for a suite that did not run to its end.
- When a test fails on a busy computer, run its file alone, and record both runs, as step 6 says. In the trial, a run with
  15 failed tests was written as a pass, because "the computer was busy".
- A row of the catalogue for many files needs a run of each file before you write its result.
- When you raise a time limit to get a clean run, name the old and the new limit in the evidence. If the limit is itself the
  promise, do not raise it.
