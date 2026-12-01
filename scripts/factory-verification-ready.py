#!/usr/bin/env python3
# shim: delegates to factory verification-ready (box 0.5)
if __name__ == '__main__':
    import os, sys
    _d = os.path.dirname(os.path.abspath(__file__))
    def _find_factory_cli():
        if os.environ.get('FACTORY_CLI'): return os.environ['FACTORY_CLI']
        here = _d
        for _ in range(8):
            for _r in ['factory-cli/target/release/factory', 'factory']:
                _c = os.path.join(here, _r)
                if os.path.isfile(_c) and os.access(_c, os.X_OK): return _c
            here = os.path.dirname(here)
        import shutil; return shutil.which('factory') or 'factory'
    os.execv(_find_factory_cli(), [_find_factory_cli(), 'verification-ready'] + sys.argv[1:])
    sys.exit(127)
