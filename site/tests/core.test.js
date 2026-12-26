// The shared core (src/lib/core) is a copy. Change it at its source, never here (its CORE.json says where).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCore } from '../src/lib/core/check_core.mjs';

test('the shared core is an unchanged copy', () => assert.deepEqual(checkCore(), []));
