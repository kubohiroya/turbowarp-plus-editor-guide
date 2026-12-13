// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {spritePairPositions} from '../src/sprites.ts';

test('a companion row stays together at each viewport edge and aligns different sprite heights', () => {
    const sizes = [{width: 70, height: 90}, {width: 80, height: 72}] as const;
    for (const rect of [
        {left: 0, top: 0, right: 35, bottom: 30},
        {left: 220, top: 0, right: 240, bottom: 30},
        {left: 0, top: 560, right: 35, bottom: 600},
        {left: 220, top: 560, right: 240, bottom: 600},
        {left: 20, top: 100, right: 900, bottom: 700}
    ]) {
        const row = spritePairPositions(rect, sizes, {width: 240, height: 600});
        const [pura, moko] = row.positions;
        assert.equal(moko!.x - pura!.x - sizes[0].width, 12);
        assert.equal(pura!.y + sizes[0].height, moko!.y + sizes[1].height);
        assert.ok(row.bounds.left >= 0 && row.bounds.right <= 240);
        assert.ok(row.bounds.top >= 0 && row.bounds.bottom <= 600);
    }
});
