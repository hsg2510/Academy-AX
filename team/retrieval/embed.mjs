import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const load = createRequire(path.join(root, 'package.json'));
const { env, pipeline } = load('@huggingface/transformers');
env.allowRemoteModels = false;
env.localModelPath = path.join(root, 'models');
env.useFSCache = false;
// macOS can return EAGAIN on synchronous reads from a large subprocess pipe.
process.stdin.setEncoding('utf8');
let payload = '';
for await (const part of process.stdin) payload += part;
const inputs = JSON.parse(payload);
if (!Array.isArray(inputs) || inputs.some((item) => typeof item !== 'string')) {
    throw new TypeError('Expected a string array');
}
const extractor = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', {
    dtype: 'q8',
    local_files_only: true,
    session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 },
});
// FeatureExtractionPipeline applies truncation using tokenizer.model_max_length.
if (extractor.tokenizer.model_max_length !== 512) throw new RangeError('Unexpected token limit');
const output = [];
for (let index = 0; index < inputs.length; index += 4) {
    const features = await extractor(inputs.slice(index, index + 4), {
        pooling: 'mean',
        normalize: true,
    });
    output.push(...features.tolist());
}
process.stdout.write(JSON.stringify(output));
