package com.statesync.sync;

import com.statesync.domain.Snapshot;
import com.statesync.util.CanonicalJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;

@Component
public class SnapshotIntegrity {

    private final String hmacKey;
    private final String hmacKeyId;

    public SnapshotIntegrity(
            @Value("${statesync.snapshot-hmac-key:}") String hmacKey,
            @Value("${statesync.snapshot-hmac-key-id:v1}") String hmacKeyId
    ) {
        this.hmacKey = hmacKey == null ? "" : hmacKey;
        this.hmacKeyId = hmacKeyId;
    }

    public boolean hmacEnabled() {
        return !hmacKey.isBlank();
    }

    public String hash(String stateJson) {
        return CanonicalJson.sha256OfJson(stateJson);
    }

    public String hmac(String stateJson, String sessionId, int version) {
        if (!hmacEnabled()) {
            return null;
        }
        String canonical = CanonicalJson.canonicalize(stateJson);
        String payload = canonical + sessionId + version;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(hmacKey.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    public boolean verify(Snapshot snap) {
        try {
            String expectedHash = hash(snap.getState());
            if (!expectedHash.equalsIgnoreCase(snap.getStateHash())) {
                return false;
            }
            if (hmacEnabled()) {
                if (snap.getStateHmac() == null) {
                    return false;
                }
                String expectedHmac = hmac(snap.getState(), snap.getSessionId(), snap.getVersion());
                return expectedHmac != null && expectedHmac.equalsIgnoreCase(snap.getStateHmac());
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public String keyId() {
        return hmacKeyId;
    }
}
