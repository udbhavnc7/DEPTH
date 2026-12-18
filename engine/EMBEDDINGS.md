# Embedding lifecycle

Treat the encoder as a versioned index dependency. Begin with BGE-small-en-v1.5 on the service CPU through FastEmbed. It is a candidate baseline. Verify actual licence, redistribution, tokenizer behaviour, truncation and query prefix from the chosen model card before downloading or publishing weights.

## Build manifest fields

Record model repository, immutable revision, model file SHA-256, tokenizer revision, numerical format, actual output dimension, pooling method, normalisation, query instruction, document prefix, maximum length, batch size, runtime version and test hardware. Store the pinned model inside a separately managed server artifact. Disable arbitrary model resolution through the query API.

## Cache and refresh

An offline build cache may reuse a document vector keyed by canonical heading and body hash, preprocessing revision and model digest. Reuse the vector bytes only. Create independent scoped row mappings. A new preprocessing or model revision invalidates all old vectors. Never retain an embedding of a private query across sessions.

## Evaluation

Compare model candidates on paired development queries under equal context and latency constraints. Include homonyms, configuration identifiers, short questions and paraphrases. Record truncation count and embedding errors. Test fixed seeds and CPU repeatability with numerical tolerances. Never claim that a larger model automatically improves usefulness.
