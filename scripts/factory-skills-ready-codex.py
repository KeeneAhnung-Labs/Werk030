#!/usr/bin/env python3
"""factory-skills-ready-codex.py — reads Codex's native skill activation records for
factory-skills-ready.py. Loaded by path on first use; not a command of its own. Stdlib only.
"""
from __future__ import annotations
import json
from pathlib import Path
import re


def codex_disabled(config_path, root, home):
    """Read only native skill activation records, without a Python 3.11 TOML dependency.

    Accept the documented [[skills.config]] path/enabled form, including literal
    strings and comments. Unsupported skill config fails closed for an explicit
    authoritative catalog; unrelated model/provider settings are never returned.
    """
    if not config_path.exists():
        return set(), False
    records, current, section = [], None, ''
    def uncomment(line):
        quote, escaped = None, False
        for index, char in enumerate(line):
            if quote == '"' and escaped:
                escaped = False
                continue
            if quote == '"' and char == '\\':
                escaped = True
            elif quote and char == quote:
                quote = None
            elif not quote and char in ('"', "'"):
                quote = char
            elif not quote and char == '#':
                return line[:index].strip()
        return line.strip()
    for raw in config_path.read_text().splitlines():
        line = uncomment(raw)
        if not line:
            continue
        if line.startswith('['):
            current = None
            if line == '[[skills.config]]':
                current = {}; records.append(current); section = 'skills.config'
            else:
                section = line.strip('[]').strip().replace(chr(34), '').replace(chr(39), '')
                if 'skills' in section and 'config' in section:
                    raise ValueError('unsupported Codex skills configuration; supply an authoritative --catalog')
            continue
        if current is not None:
            match = re.fullmatch(r'(path|enabled)\s*=\s*(.+)', line)
            if not match or match[1] in current:
                raise ValueError('unsupported Codex skill record; supply an authoritative --catalog')
            key, value = match.groups()
            if key == 'enabled':
                if value not in ('true', 'false'):
                    raise ValueError('invalid Codex skill enabled value')
                current[key] = value == 'true'
            else:
                try:
                    if re.fullmatch(r"'[^']*'", value):
                        value = value[1:-1]
                    else:
                        value = json.loads(value)
                except ValueError:
                    raise ValueError('unsupported Codex skill path string; supply an authoritative --catalog')
                if not isinstance(value, str):
                    raise ValueError('Codex skill path must be a string')
                if value.startswith('~/'):
                    value = str(home / value[2:])
                if not Path(value).is_absolute():
                    raise ValueError('Codex skill path must be absolute')
                current[key] = str(Path(value).resolve())
        elif (section == 'skills' and re.match(r'''(?:config|["']config["'])\s*(?:=|\.)''', line)) or re.match(r'''(?:skills|["']skills["'])\s*\.\s*(?:config|["']config["'])\s*(?:=|\.)''', line) or (not section and re.match(r'''(?:skills|["']skills["'])\s*=''', line)):
            raise ValueError('unsupported Codex inline skills configuration; supply an authoritative --catalog')
    disabled = set()
    for record in records:
        if 'path' not in record:
            raise ValueError('Codex skill record needs path')
        if record.get('enabled', True) is False:
            disabled.add(record['path'])
    return disabled, bool(records)
