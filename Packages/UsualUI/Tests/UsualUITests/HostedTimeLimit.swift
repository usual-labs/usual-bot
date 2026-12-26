import Testing

extension Trait where Self == TimeLimitTrait {
    /// The one time limit for UsualUI's suites. It holds because `scripts/check.sh` runs the
    /// package with `--no-parallel`: run in parallel, every test waits its turn on the one main
    /// actor from the run's first second, so a limit counted the whole run (478 s on CI) and
    /// tests of a few seconds ran out of time. Run one at a time on the Mac, 26 December 2026,
    /// the run took 477.5 s, the slowest test 19 s and the slowest suite 50 s: two minutes is six
    /// times the slowest test, and still ends a hang well before CI's own limits.
    static var hostedTimeLimit: Self { .timeLimit(.minutes(2)) }
}
