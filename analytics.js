(() => {
    'use strict';


    const SUPABASE_URL =
        'https://czmvoxnatfrwehpkfrxb.supabase.co';

    const SUPABASE_PUBLISHABLE_KEY =
        'sb_publishable_qedQsng3KnBpfdsTO16ATQ_XCG7wN0V';

    const HEARTBEAT_MS = 5000;

    const VISITOR_STORAGE_KEY = 'attention_visitor_id';



    const sessionId = createUuid();

    const visitorId = getOrCreateVisitorId();

    const clientStartedAt = new Date().toISOString();

    const performanceStartedAt = performance.now();

    let sequenceNo = 1;

    let closed = false;

    let visibleAccumulatedMs = 0;

    let visibleSince =
        document.visibilityState === 'visible'
            ? performanceStartedAt
            : null;

    let lastCapturedVisibleMs = 0;



    function createUuid() {
        if (crypto.randomUUID) {
            return crypto.randomUUID();
        }

        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);

        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;

        const hex = [...bytes]
            .map(byte => byte.toString(16).padStart(2, '0'));

        return [
            hex.slice(0, 4).join(''),
            hex.slice(4, 6).join(''),
            hex.slice(6, 8).join(''),
            hex.slice(8, 10).join(''),
            hex.slice(10, 16).join('')
        ].join('-');
    }


    function isUuid(value) {
        return (
            typeof value === 'string' &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
                .test(value)
        );
    }


    function getOrCreateVisitorId() {
        try {
            const storedVisitorId =
                localStorage.getItem(VISITOR_STORAGE_KEY);

            if (isUuid(storedVisitorId)) {
                return storedVisitorId;
            }

            const visitorId = createUuid();

            localStorage.setItem(
                VISITOR_STORAGE_KEY,
                visitorId
            );

            return visitorId;
        } catch (error) {
            console.warn(
                '[attention] visitor id storage failed',
                error
            );
        }

        return createUuid();
    }



    async function rpc(functionName, body, keepalive = false) {
        const response = await fetch(
            `${SUPABASE_URL}/rest/v1/rpc/${functionName}`,
            {
                method: 'POST',

                headers: {
                    'apikey': SUPABASE_PUBLISHABLE_KEY,
                    'Content-Type': 'application/json'
                },

                body: JSON.stringify(body),

                keepalive,

                cache: 'no-store'
            }
        );

        if (!response.ok) {
            const message = await response.text();

            throw new Error(
                `Supabase ${response.status}: ${message}`
            );
        }

        const text = await response.text();

        return text
            ? JSON.parse(text)
            : null;
    }


    const sessionReady = rpc(
        'start_attention_session_v2',
        {
            p_session_id: sessionId,
            p_visitor_id: visitorId,
            p_client_started_at: clientStartedAt
        }
    ).then(() => true).catch(error => {
        console.warn(
            '[attention] session start failed',
            error
        );

        return false;
    });



    function elapsedMs(now = performance.now()) {
        return Math.max(
            0,
            Math.round(now - performanceStartedAt)
        );
    }


    function currentVisibleMs(now = performance.now()) {
        if (visibleSince === null) {
            return visibleAccumulatedMs;
        }

        return (
            visibleAccumulatedMs +
            Math.max(0, now - visibleSince)
        );
    }


    function pauseVisible(now = performance.now()) {
        if (visibleSince === null) {
            return;
        }

        visibleAccumulatedMs +=
            Math.max(0, now - visibleSince);

        visibleSince = null;
    }


    function resumeVisible(now = performance.now()) {
        if (visibleSince !== null) {
            return;
        }

        visibleSince = now;
    }



    let sendQueue = Promise.resolve();


    function makePayload(
        eventType,
        now = performance.now()
    ) {
        const visibleElapsedMs =
            Math.round(currentVisibleMs(now));

        const deltaVisibleMs =
            Math.max(
                0,
                visibleElapsedMs -
                lastCapturedVisibleMs
            );

        lastCapturedVisibleMs =
            visibleElapsedMs;

        return {
            p_session_id: sessionId,

            p_sequence_no: sequenceNo++,

            p_event_type: eventType,

            p_client_occurred_at:
                new Date().toISOString(),

            p_client_elapsed_ms:
                elapsedMs(now),

            p_visible_elapsed_ms:
                visibleElapsedMs,

            p_delta_visible_ms:
                Math.min(deltaVisibleMs, 60000)
        };
    }


    function sendEvent(
        eventType,
        {
            now = performance.now(),
            keepalive = false
        } = {}
    ) {
        if (closed && eventType !== 'session_end') {
            return;
        }

        const payload =
            makePayload(eventType, now);

        sendQueue =
            sendQueue
                .catch(() => {})
                .then(async () => {
                    const ready =
                        await sessionReady;

                    if (!ready) {
                        return;
                    }

                    await rpc(
                        'record_attention_event',
                        payload,
                        keepalive
                    );
                })
                .catch(error => {
                    console.warn(
                        `[attention] ${eventType} failed`,
                        error
                    );
                });
    }

    sessionReady.then(ready => {
        if (!ready) {
            return;
        }

        sendEvent(
            document.visibilityState === 'visible'
                ? 'visible'
                : 'hidden'
        );
    });



    setInterval(() => {
        if (closed) {
            return;
        }

        if (document.visibilityState === 'visible') {
            sendEvent('heartbeat');
        }
    }, HEARTBEAT_MS);



    document.addEventListener(
        'visibilitychange',
        () => {
            const now = performance.now();

            if (document.visibilityState === 'hidden') {
                pauseVisible(now);

                sendEvent(
                    'hidden',
                    {
                        now,
                        keepalive: true
                    }
                );
            } else {
                resumeVisible(now);

                sendEvent(
                    'visible',
                    { now }
                );
            }
        }
    );



    window.addEventListener(
        'focus',
        () => {
            sendEvent('focus');
        }
    );


    window.addEventListener(
        'blur',
        () => {
            sendEvent('blur');
        }
    );



    window.addEventListener(
        'pageshow',
        () => {
            if (
                document.visibilityState === 'visible'
            ) {
                resumeVisible(
                    performance.now()
                );
            }

            sendEvent('pageshow');
        }
    );


    window.addEventListener(
        'pagehide',
        event => {
            const now =
                performance.now();

            pauseVisible(now);

            if (event.persisted) {
                sendEvent(
                    'pagehide',
                    {
                        now,
                        keepalive: true
                    }
                );

                return;
            }

            closed = true;

            const payload =
                makePayload(
                    'session_end',
                    now
                );

            // Финальный запрос отправляем непосредственно,
            // используя fetch keepalive.
            sessionReady
                .then(ready => {
                    if (!ready) {
                        return;
                    }

                    return rpc(
                        'record_attention_event',
                        payload,
                        true
                    );
                })
                .catch(error => {
                    console.warn(
                        '[attention] final event failed',
                        error
                    );
                });
        }
    );

    document.addEventListener(
        'freeze',
        () => {
            const now =
                performance.now();

            pauseVisible(now);

            sendEvent(
                'freeze',
                {
                    now,
                    keepalive: true
                }
            );
        }
    );


    document.addEventListener(
        'resume',
        () => {
            const now =
                performance.now();

            if (
                document.visibilityState === 'visible'
            ) {
                resumeVisible(now);
            }

            sendEvent(
                'resume',
                { now }
            );
        }
    );

})();
