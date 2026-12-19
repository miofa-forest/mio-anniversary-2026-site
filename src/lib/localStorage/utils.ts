import * as v from 'valibot';

/**
 * Encoder/decoder for arbitrary typescript interfaces to and from JSON.
 *
 * @template T The type being encoded/decoded
 * @template EncodeSchema The encoding schema
 * @template DecodeSchema The decoding schema
 */
export class JsonEncoder<
	T,
	EncodeSchema extends v.GenericSchema<T, unknown>,
	DecodeSchema extends v.GenericSchema<v.InferOutput<EncodeSchema>, T>
> {
	/** The encoding schema to use */
	#encodeSchema: EncodeSchema;
	/** The decoding schema to use */
	#decodeSchema: DecodeSchema;

	/**
	 * Creates a new instance.
	 *
	 * @param encodeSchema The encoding schema to use
	 * @param decodeSchema The decoding schema to use
	 */
	constructor(encodeSchema: EncodeSchema, decodeSchema: DecodeSchema) {
		this.#encodeSchema = encodeSchema;
		this.#decodeSchema = decodeSchema;
	}

	/**
	 * Encodes a value.
	 *
	 * @param value The value to encode
	 * @returns The encoded value
	 */
	encode(value: T): v.InferInput<DecodeSchema> {
		return v.parse(this.#encodeSchema, value);
	}

	/**
	 * Decodes a value.
	 *
	 * @param encoded The value to decode
	 * @returns The decoded value
	 */
	decode(encoded: v.InferInput<DecodeSchema>): T {
		return v.parse(this.#decodeSchema, encoded);
	}
}
