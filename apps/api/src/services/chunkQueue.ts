import {RedisClient} from "../lib/redis.js";

export interface ChunkRecord {
    seq: number;
    objectKey: string;
    receivedAt: string;
    isFinal?: boolean;
}

export class ChunkQueueService{
    private readonly ttlSeconds = 60 * 60 * 24; //24 hr de ventana

    constructor(private readonly redis: RedisClient) {}

    private keys(sessionId: string) {
        return {
            seqs: `proctoring:session:${sessionId}:seqs`,
            chunks: `proctoring:session:${sessionId}:chunks`,
            meta: `proctoring:session:${sessionId}:meta`,
            idem: (key: string) => `proctoring:session:${sessionId}:idem:${key}`,
        };
    }

    async registerChunk(params: {
        sessionId: string;
        seq: number;
        objectKey: string;
        idemopotencyKey: string;
        isFinal?: boolean;
    }) {
        const k = this.keys(params.sessionId);

        //1. Idempotencia:si ya se procesó este reintento, no duplicar
        const acquired = await this.redis.set(
            k.idem(params.idemopotencyKey),
            String(params.seq),
            "EX",
            this.ttlSeconds,
            "NX"
        );
        if(!acquired){
            return { duplicate: true, seq: params.seq};
        }

        const record: ChunkRecord = {
            seq: params.seq,
            objectKey: params.objectKey,
            receivedAt: new Date().toISOString(),
            isFinal: Boolean(params.isFinal),
        };

        const pipe = this.redis.multi();
        pipe.sadd(k.seqs, String(params.seq));
        pipe.hset(k.chunks, String(params.seq), JSON.stringify(record));
        if(params.isFinal){
            pipe.hset(k.meta, "finalReceived", "1", "expectedTotalChinks", String(params.seq + 1));
        }
        pipe.expire(k.seqs, this.ttlSeconds);
        pipe.expire(k.chunks, this.ttlSeconds);
        pipe.expire(k.meta, this.ttlSeconds);
        await pipe.exec();

        return { duplicate: false, seq: params.seq};
    }

    async sesionFinalizada(sessionId: string, expectedTotalChinks: number) {
        const k = this.keys(sessionId);

        await this.redis.hset(
            k.meta,
            "expectedTotalChinks",
            String(expectedTotalChinks),
            "finalReceived",
            "1"
        );

        const rawSeqs = await this.redis.smembers(k.seqs);
        const received = new Set(rawSeqs.map(Number));

        const missingSeqs: number[] =[];
        for(let i=0; i<expectedTotalChinks; i++){
            if(!received.has(i)) missingSeqs.push(i);
        }

        const status = missingSeqs.length === 0 ? "COMPLETE":"PENDING_CHUNKS";
        await this.redis.hset(k.meta, "status", status);
    
        return { sessionId, status, expectedTotalChinks, missingSeqs};
    }

    async getSessionState(sessionId: string){
        const k = this.keys(sessionId);
        const [meta, rawSeqs] = await Promise.all([
            this.redis.hgetall(k.meta),
            this.redis.smembers(k.seqs),
        ]);

        const expectedTotal = meta.expectedTotalChinks ? Number(meta.expectedTotalChinks): null;
        const receivedSeqs = rawSeqs.map(Number).sort((a: number,b: number) => a - b);

        let missingSeqs:number[] =[];
        if(expectedTotal !== null){
            const seen = new Set(receivedSeqs);
            for (let i = 0;i<expectedTotal; i++){
                if(!seen.has(i)) missingSeqs.push(i);
            }
        }

        return{
            sessionId,
            status: meta.status ?? "RECORDING",
            finalReceived:meta.finalReceived === "1",
            expectedTotal,
            receivedCount: receivedSeqs.length,
            missingSeqs,
        };
    }
}