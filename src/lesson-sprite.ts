// SPDX-License-Identifier: MPL-2.0
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';

/** Give authored broadcast messages a private name before the VM merges the sprite into a project. */
export function isolateLessonBroadcasts(data: ArrayBuffer, namespace: string): Uint8Array {
    const files = unzipSync(new Uint8Array(data));
    if (!files['sprite.json']) throw new Error('A lesson must supply a sprite archive');
    const sprite = JSON.parse(strFromU8(files['sprite.json']));
    if (sprite.isStage !== false || !sprite.blocks || !sprite.broadcasts) throw new Error('Invalid lesson sprite');
    const names = new Map<string, {id: string; name: string}>();
    for (const [id, name] of Object.entries(sprite.broadcasts)) {
        if (typeof name !== 'string') throw new Error('Invalid broadcast');
        names.set(id, {id: namespace + ':' + id, name: name + '（講座 ' + namespace + '）'});
    }
    if (!names.size) return new Uint8Array(data);
    const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
            if (value[0] === 11 && names.has(value[2])) {
                const replacement = names.get(value[2])!;
                value[1] = replacement.name; value[2] = replacement.id;
            } else value.forEach(visit);
        } else if (value && typeof value === 'object') Object.values(value).forEach(visit);
    };
    for (const block of Object.values(sprite.blocks) as Array<{fields?: Record<string, unknown[]>; inputs?: unknown}>) {
        const field = block.fields?.BROADCAST_OPTION;
        if (field && names.has(String(field[1]))) {
            const replacement = names.get(String(field[1]))!;
            field[0] = replacement.name; field[1] = replacement.id;
        }
        visit(block.inputs);
    }
    sprite.broadcasts = Object.fromEntries([...names.values()].map(value => [value.id, value.name]));
    files['sprite.json'] = strToU8(JSON.stringify(sprite));
    return zipSync(files, {mtime: new Date(1980, 0, 1)});
}
