#!/usr/bin/env python3
# shim: delegates to stf verification-ready (box 0.5)
if __name__ == '__main__':
    import os, sys
    _d = os.path.dirname(os.path.abspath(__file__))
    def _find_stf():
        if os.environ.get('STF'): return os.environ['STF']
        here = _d
        for _ in range(8):
            for _r in ['stf/target/release/stf', 'stf']:
                _c = os.path.join(here, _r)
                if os.path.isfile(_c) and os.access(_c, os.X_OK): return _c
            here = os.path.dirname(here)
        import shutil; return shutil.which('stf') or 'stf'
    os.execv(_find_stf(), [_find_stf(), 'verification-ready'] + sys.argv[1:])
    sys.exit(127)
