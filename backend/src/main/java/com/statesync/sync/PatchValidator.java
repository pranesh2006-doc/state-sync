package com.statesync.sync;

import com.fasterxml.jackson.databind.JsonNode;
import com.statesync.domain.enums.RejectCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

@Component
public class PatchValidator {

    private final int maxPatchBytes;
    private final int maxFieldKeys;
    private final int maxStringLength;
    private final SensitiveFieldGuard sensitiveFieldGuard;

    public PatchValidator(
            @Value("${statesync.max-patch-bytes}") int maxPatchBytes,
            @Value("${statesync.max-field-keys}") int maxFieldKeys,
            @Value("${statesync.max-string-length}") int maxStringLength,
            SensitiveFieldGuard sensitiveFieldGuard
    ) {
        this.maxPatchBytes = maxPatchBytes;
        this.maxFieldKeys = maxFieldKeys;
        this.maxStringLength = maxStringLength;
        this.sensitiveFieldGuard = sensitiveFieldGuard;
    }

    public record Failure(RejectCode code, String message) {}

    public Failure validate(Map<String, JsonNode> set, Set<String> unset, String rawPatchJson) {
        if (rawPatchJson != null && rawPatchJson.getBytes().length > maxPatchBytes) {
            return new Failure(RejectCode.PAYLOAD_TOO_LARGE, "payload exceeds size limit");
        }
        int keys = (set == null ? 0 : set.size()) + (unset == null ? 0 : unset.size());
        if (keys == 0) {
            return new Failure(RejectCode.VALIDATION_FAILED, "empty patch");
        }
        if (keys > maxFieldKeys) {
            return new Failure(RejectCode.PAYLOAD_TOO_LARGE, "too many keys");
        }
        if (set != null) {
            for (Map.Entry<String, JsonNode> e : set.entrySet()) {
                Failure f = validateKeyValue(e.getKey(), e.getValue());
                if (f != null) {
                    return f;
                }
            }
        }
        if (unset != null) {
            for (String key : unset) {
                Failure f = validateKey(key);
                if (f != null) {
                    return f;
                }
            }
        }
        return null;
    }

    public Failure validateKey(String key) {
        if (key == null || key.isBlank() || key.length() > 120 || !Pattern.matches("[a-zA-Z0-9._-]+", key)) {
            return new Failure(RejectCode.VALIDATION_FAILED, "invalid field key");
        }
        if (sensitiveFieldGuard.isSensitive(key)) {
            return new Failure(RejectCode.SENSITIVE_FIELD, "sensitive field key");
        }
        return null;
    }

    public Failure validateKeyValue(String key, JsonNode value) {
        Failure keyFail = validateKey(key);
        if (keyFail != null) {
            return keyFail;
        }
        if (value == null || value.isMissingNode()) {
            return new Failure(RejectCode.VALIDATION_FAILED, "null node not allowed; use JSON null");
        }
        if (value.isObject() || value.isArray() || value.isFloatingPointNumber()) {
            return new Failure(RejectCode.VALIDATION_FAILED, "value must be string, boolean, integer, or null");
        }
        if (value.isTextual() && value.asText().length() > maxStringLength) {
            return new Failure(RejectCode.VALIDATION_FAILED, "string too long");
        }
        return null;
    }
}
