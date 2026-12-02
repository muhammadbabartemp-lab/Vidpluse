/**
 * VidRush / VidPulse - Pure JavaScript In-Browser Streaming MP4 Muxer
 * Fast, lightweight ISOBMFF container muxer for WebCodecs Video & Audio streams.
 * Generates standard playable MP4 (H.264 + AAC) compatible with all browsers & players.
 */

class MP4Muxer {
    constructor(options = {}) {
        this.width = options.width || 1920;
        this.height = options.height || 1080;
        this.fps = options.fps || 30;
        this.timescale = 90000; // Standard 90kHz video clock
        this.audioTimescale = options.audioSampleRate || 44100;
        this.audioChannels = options.audioChannels || 2;

        this.videoChunks = [];
        this.audioChunks = [];
        this.avcDecoderConfig = null;
        this.audioDecoderConfig = null;

        this.mdatSize = 0;
        this.isFinalized = false;
    }

    /**
     * Add an encoded H.264 video chunk
     * @param {EncodedVideoChunk} chunk
     * @param {EncodedVideoChunkMetadata} [metadata]
     */
    addVideoChunk(chunk, metadata) {
        if (this.isFinalized) return;
        if (metadata && metadata.decoderConfig && metadata.decoderConfig.description) {
            this.avcDecoderConfig = new Uint8Array(metadata.decoderConfig.description);
        }

        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);

        this.videoChunks.push({
            data: data,
            timestamp: chunk.timestamp, // in microseconds
            duration: chunk.duration || (1000000 / this.fps),
            type: chunk.type // 'key' or 'delta'
        });

        this.mdatSize += data.byteLength;
    }

    /**
     * Add an encoded AAC audio chunk
     * @param {EncodedAudioChunk} chunk
     * @param {EncodedAudioChunkMetadata} [metadata]
     */
    addAudioChunk(chunk, metadata) {
        if (this.isFinalized) return;
        if (metadata && metadata.decoderConfig && metadata.decoderConfig.description) {
            this.audioDecoderConfig = new Uint8Array(metadata.decoderConfig.description);
        }

        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);

        this.audioChunks.push({
            data: data,
            timestamp: chunk.timestamp,
            duration: chunk.duration || 0
        });

        this.mdatSize += data.byteLength;
    }

    /**
     * Finalize muxing and return standard MP4 Blob
     * @returns {Blob}
     */
    finalize() {
        this.isFinalized = true;

        // 1. Build ftyp Box
        const ftyp = this._buildFtypBox();

        // 2. Compute Track Durations
        const totalVideoDurationMicro = this.videoChunks.length > 0
            ? this.videoChunks[this.videoChunks.length - 1].timestamp + this.videoChunks[this.videoChunks.length - 1].duration
            : 0;
        const totalAudioDurationMicro = this.audioChunks.length > 0
            ? this.audioChunks[this.audioChunks.length - 1].timestamp + this.audioChunks[this.audioChunks.length - 1].duration
            : 0;

        // Duration in Movie Timescale (90kHz standard)
        const videoDurationInMovieTimescale = Math.round((totalVideoDurationMicro / 1000000) * this.timescale);
        const audioDurationInMovieTimescale = Math.round((totalAudioDurationMicro / 1000000) * this.timescale);
        const movieDuration = Math.max(videoDurationInMovieTimescale, audioDurationInMovieTimescale);

        // Duration in Media Timescales
        const videoMediaDuration = videoDurationInMovieTimescale;
        const audioMediaDuration = Math.round((totalAudioDurationMicro / 1000000) * this.audioTimescale);

        // 3. Collect mdat payload and offsets
        const mdatHeaderSize = 8;

        // Temporary build moov box with placeholder offsets to calculate exact size
        let moov = this._buildMoovBox(0, movieDuration, videoDurationInMovieTimescale, audioDurationInMovieTimescale, audioMediaDuration);
        const actualMdatOffset = ftyp.byteLength + moov.byteLength + mdatHeaderSize;

        // Rebuild moov with accurate chunk byte offsets (Fast-Start / moov-at-beginning)
        moov = this._buildMoovBox(actualMdatOffset, movieDuration, videoDurationInMovieTimescale, audioDurationInMovieTimescale, audioMediaDuration);

        // 4. Build mdat Box
        const mdat = this._buildMdatBox();

        // 5. Combine into single Blob
        return new Blob([ftyp, moov, mdat], { type: 'video/mp4' });
    }

    // ==========================================
    // INTERNAL ISOBMFF BOX BUILDERS
    // ==========================================

    _box(type, ...children) {
        const payloadSize = children.reduce((acc, c) => acc + (c ? (c.byteLength || 0) : 0), 0);
        const size = 8 + payloadSize;
        const buf = new Uint8Array(size);
        const view = new DataView(buf.buffer);

        view.setUint32(0, size);
        for (let i = 0; i < 4; i++) {
            buf[4 + i] = type.charCodeAt(i);
        }

        let offset = 8;
        for (const child of children) {
            if (child) {
                buf.set(new Uint8Array(child.buffer || child), offset);
                offset += child.byteLength;
            }
        }
        return buf;
    }

    _fullBox(type, version = 0, flags = 0, ...children) {
        const payloadSize = children.reduce((acc, c) => acc + (c ? (c.byteLength || 0) : 0), 0);
        const size = 12 + payloadSize;
        const buf = new Uint8Array(size);
        const view = new DataView(buf.buffer);

        view.setUint32(0, size);
        for (let i = 0; i < 4; i++) {
            buf[4 + i] = type.charCodeAt(i);
        }
        view.setUint8(8, version);
        view.setUint8(9, (flags >> 16) & 0xff);
        view.setUint8(10, (flags >> 8) & 0xff);
        view.setUint8(11, flags & 0xff);

        let offset = 12;
        for (const child of children) {
            if (child) {
                buf.set(new Uint8Array(child.buffer || child), offset);
                offset += child.byteLength;
            }
        }
        return buf;
    }

    _buildFtypBox() {
        const brands = ['isom', 'mp42', 'avc1', 'iso2'];
        const buf = new Uint8Array(8 + 8 + brands.length * 4);
        const view = new DataView(buf.buffer);

        view.setUint32(0, buf.byteLength);
        buf.set([0x66, 0x74, 0x79, 0x70], 4); // 'ftyp'
        buf.set([0x69, 0x73, 0x6f, 0x6d], 8); // major_brand = 'isom'
        view.setUint32(12, 0x00000200); // minor_version

        let pos = 16;
        for (const b of brands) {
            for (let i = 0; i < 4; i++) buf[pos++] = b.charCodeAt(i);
        }
        return buf;
    }

    _buildMoovBox(mdatStartOffset, movieDuration, videoTrackDuration, audioTrackDuration, audioMediaDuration) {
        const mvhd = this._buildMvhdBox(movieDuration);
        const trakVideo = this._buildVideoTrakBox(mdatStartOffset, videoTrackDuration);
        const trakAudio = this.audioChunks.length > 0
            ? this._buildAudioTrakBox(mdatStartOffset, audioTrackDuration, audioMediaDuration)
            : null;

        return this._box('moov', mvhd, trakVideo, trakAudio);
    }

    _buildMvhdBox(duration) {
        const buf = new Uint8Array(108);
        const view = new DataView(buf.buffer);
        view.setUint32(0, 108);
        buf.set([0x6d, 0x76, 0x68, 0x64], 4); // 'mvhd'
        view.setUint8(8, 0); // version
        view.setUint32(12, 0); // creation_time
        view.setUint32(16, 0); // modification_time
        view.setUint32(20, this.timescale); // timescale
        view.setUint32(24, duration); // duration
        view.setUint32(28, 0x00010000); // rate 1.0
        view.setUint16(32, 0x0100); // volume 1.0

        // Matrix (Identity)
        const matrix = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];
        let mPos = 44;
        for (const m of matrix) {
            view.setUint32(mPos, m);
            mPos += 4;
        }
        view.setUint32(104, 3); // next_track_ID
        return buf;
    }

    _buildVideoTrakBox(mdatStartOffset, totalDuration) {
        // 1. tkhd
        const tkhd = new Uint8Array(92);
        const tView = new DataView(tkhd.buffer);
        tView.setUint32(0, 92);
        tkhd.set([0x74, 0x6b, 0x68, 0x64], 4); // 'tkhd'
        tView.setUint8(8, 0); // version
        tView.setUint32(9, 0x000007); // flags = enabled | in_movie | in_preview
        tView.setUint32(20, 1); // track_id = 1
        tView.setUint32(28, totalDuration); // duration in movie timescale
        // matrix
        const matrix = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];
        let mPos = 48;
        for (const m of matrix) {
            tView.setUint32(mPos, m);
            mPos += 4;
        }
        tView.setUint32(84, (this.width << 16)); // width
        tView.setUint32(88, (this.height << 16)); // height

        // 2. mdia
        const mdhd = this._fullBox('mdhd', 0, 0, this._bytes32Array([0, 0, this.timescale, totalDuration, 0x55c40000])); // language 'und'
        const hdlr = this._fullBox('hdlr', 0, 0, this._bytes32Array([0, 0x76696465, 0, 0, 0]), this._stringBytes('VideoHandler\0')); // 'vide'
        
        // 3. minf -> stbl
        const vmhd = this._fullBox('vmhd', 0, 1, new Uint8Array(8)); // graphicsmode 0
        const dinf = this._box('dinf', this._fullBox('dref', 0, 0, this._bytes32Array([1]), this._fullBox('url ', 0, 1)));

        // stbl boxes
        const stsd = this._buildAvcStsdBox();
        const stts = this._buildVideoSttsBox(this.videoChunks);
        const stss = this._buildStssBox(this.videoChunks);
        const stsc = this._buildStscBox(this.videoChunks.length);
        const stsz = this._buildStszBox(this.videoChunks);
        const stco = this._buildStcoBox(this.videoChunks, mdatStartOffset, 0);

        const stbl = this._box('stbl', stsd, stts, stss, stsc, stsz, stco);
        const minf = this._box('minf', vmhd, dinf, stbl);
        const mdia = this._box('mdia', mdhd, hdlr, minf);

        return this._box('trak', tkhd, mdia);
    }

    _buildAudioTrakBox(mdatStartOffset, trackDuration, mediaDuration) {
        const tkhd = new Uint8Array(92);
        const tView = new DataView(tkhd.buffer);
        tView.setUint32(0, 92);
        tkhd.set([0x74, 0x6b, 0x68, 0x64], 4);
        tView.setUint8(8, 0);
        tView.setUint32(9, 0x000007);
        tView.setUint32(20, 2); // track_id = 2
        tView.setUint32(28, trackDuration); // in movie timescale (90000)
        tView.setUint16(44, 0x0100); // volume

        const matrix = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];
        let mPos = 48;
        for (const m of matrix) {
            tView.setUint32(mPos, m);
            mPos += 4;
        }

        const mdhd = this._fullBox('mdhd', 0, 0, this._bytes32Array([0, 0, this.audioTimescale, mediaDuration, 0x55c40000]));
        const hdlr = this._fullBox('hdlr', 0, 0, this._bytes32Array([0, 0x736f756e, 0, 0, 0]), this._stringBytes('SoundHandler\0')); // 'soun'

        const smhd = this._fullBox('smhd', 0, 0, new Uint8Array(4));
        const dinf = this._box('dinf', this._fullBox('dref', 0, 0, this._bytes32Array([1]), this._fullBox('url ', 0, 1)));

        const stsd = this._buildMp4aStsdBox();
        const stts = this._buildAudioSttsBox(this.audioChunks);
        const stsc = this._buildStscBox(this.audioChunks.length);
        const stsz = this._buildStszBox(this.audioChunks);

        // Video payload precedes audio payload in mdat
        const videoPayloadSize = this.videoChunks.reduce((acc, c) => acc + c.data.byteLength, 0);
        const stco = this._buildStcoBox(this.audioChunks, mdatStartOffset, videoPayloadSize);

        const stbl = this._box('stbl', stsd, stts, stsc, stsz, stco);
        const minf = this._box('minf', smhd, dinf, stbl);
        const mdia = this._box('mdia', mdhd, hdlr, minf);

        return this._box('trak', tkhd, mdia);
    }

    _buildAvcStsdBox() {
        const avcC = this.avcDecoderConfig
            ? this._box('avcC', this.avcDecoderConfig)
            : this._box('avcC', new Uint8Array([0x01, 0x64, 0x00, 0x28, 0xff, 0xe1, 0x00, 0x00, 0x00]));

        const avc1 = new Uint8Array(86);
        const view = new DataView(avc1.buffer);
        view.setUint32(0, 86 + avcC.byteLength);
        avc1.set([0x61, 0x76, 0x63, 0x31], 4); // 'avc1'
        view.setUint16(14, 1); // data_reference_index
        view.setUint16(32, this.width);
        view.setUint16(34, this.height);
        view.setUint32(36, 0x00480000); // 72 dpi
        view.setUint32(40, 0x00480000);
        view.setUint16(48, 1); // frame_count
        view.setUint16(82, 0x0018); // depth 24
        view.setInt16(84, -1); // pre_defined

        const fullAvc1 = new Uint8Array(avc1.byteLength + avcC.byteLength);
        fullAvc1.set(avc1, 0);
        fullAvc1.set(avcC, avc1.byteLength);

        return this._fullBox('stsd', 0, 0, this._bytes32Array([1]), fullAvc1);
    }

    _buildMp4aStsdBox() {
        const esds = this.audioDecoderConfig
            ? this._fullBox('esds', 0, 0, this.audioDecoderConfig)
            : this._fullBox('esds', 0, 0, new Uint8Array([
                0x03, 0x19, 0x00, 0x00, 0x00, 0x04, 0x11, 0x40, 0x15, 0x00, 0x00, 0x00,
                0x00, 0x02, 0xee, 0x00, 0x00, 0x02, 0xee, 0x00, 0x05, 0x02, 0x12, 0x10, 0x06, 0x01, 0x02
              ]));

        const mp4a = new Uint8Array(36);
        const view = new DataView(mp4a.buffer);
        view.setUint32(0, 36 + esds.byteLength);
        mp4a.set([0x6d, 0x70, 0x34, 0x61], 4); // 'mp4a'
        view.setUint16(14, 1);
        view.setUint16(24, this.audioChannels);
        view.setUint16(26, 16); // 16 bits
        view.setUint32(32, this.audioTimescale << 16);

        const fullMp4a = new Uint8Array(mp4a.byteLength + esds.byteLength);
        fullMp4a.set(mp4a, 0);
        fullMp4a.set(esds, mp4a.byteLength);

        return this._fullBox('stsd', 0, 0, this._bytes32Array([1]), fullMp4a);
    }

    _buildVideoSttsBox(chunks) {
        if (chunks.length === 0) {
            return this._fullBox('stts', 0, 0, this._bytes32Array([0]));
        }
        const delta = Math.max(1, Math.round((1 / this.fps) * this.timescale));
        const entries = [chunks.length, delta];
        return this._fullBox('stts', 0, 0, this._bytes32Array([1]), this._bytes32Array(entries));
    }

    _buildAudioSttsBox(chunks) {
        if (chunks.length === 0) {
            return this._fullBox('stts', 0, 0, this._bytes32Array([0]));
        }
        // AAC audio frame standard is 1024 samples per chunk
        const delta = 1024;
        const entries = [chunks.length, delta];
        return this._fullBox('stts', 0, 0, this._bytes32Array([1]), this._bytes32Array(entries));
    }

    _buildStssBox(chunks) {
        const keyIndices = [];
        chunks.forEach((c, idx) => {
            if (c.type === 'key') keyIndices.push(idx + 1); // 1-indexed
        });
        if (keyIndices.length === 0) keyIndices.push(1);

        const payload = [keyIndices.length, ...keyIndices];
        return this._fullBox('stss', 0, 0, this._bytes32Array(payload));
    }

    _buildStscBox(chunkCount) {
        // 1 sample per chunk
        return this._fullBox('stsc', 0, 0, this._bytes32Array([1, 1, 1, 1]));
    }

    _buildStszBox(chunks) {
        const sizes = chunks.map(c => c.data.byteLength);
        const payload = [0, chunks.length, ...sizes];
        return this._fullBox('stsz', 0, 0, this._bytes32Array(payload));
    }

    _buildStcoBox(chunks, mdatStartOffset, trackByteOffset) {
        let runningOffset = mdatStartOffset + trackByteOffset;
        const offsets = [];
        for (const c of chunks) {
            offsets.push(runningOffset);
            runningOffset += c.data.byteLength;
        }
        const payload = [offsets.length, ...offsets];
        return this._fullBox('stco', 0, 0, this._bytes32Array(payload));
    }

    _buildMdatBox() {
        const header = new Uint8Array(8);
        const view = new DataView(header.buffer);
        const size = 8 + this.mdatSize;
        view.setUint32(0, size);
        header.set([0x6d, 0x64, 0x61, 0x74], 4); // 'mdat'

        const parts = [header];
        for (const vc of this.videoChunks) {
            parts.push(vc.data);
        }
        for (const ac of this.audioChunks) {
            parts.push(ac.data);
        }
        return new Blob(parts);
    }

    _bytes32Array(nums) {
        const buf = new Uint8Array(nums.length * 4);
        const view = new DataView(buf.buffer);
        nums.forEach((n, idx) => view.setUint32(idx * 4, n));
        return buf;
    }

    _stringBytes(str) {
        const buf = new Uint8Array(str.length);
        for (let i = 0; i < str.length; i++) buf[i] = str.charCodeAt(i);
        return buf;
    }
}

// Export for Worker / Window
if (typeof self !== 'undefined') self.MP4Muxer = MP4Muxer;
if (typeof window !== 'undefined') window.MP4Muxer = MP4Muxer;
