package com.statesync.sync;

import com.fasterxml.jackson.databind.node.DoubleNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import com.statesync.domain.Snapshot;
import com.statesync.domain.enums.RejectCode;
import com.statesync.security.AuthRateLimitFilter;
import com.statesync.security.JwtService;
import com.statesync.util.CanonicalJson;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class ValidationAndIntegrityTest {

    @Test
    void T_SEC_2_sensitiveKeysRejected() {
        SensitiveFieldGuard guard = new SensitiveFieldGuard(List.of(
                "(?i).*password.*", "(?i).*ssn.*", "(?i).*secret.*", "(?i).*token.*", "(?i).*pan.*", "(?i).*card.?number.*"
        ));
        PatchValidator validator = new PatchValidator(32768, 200, 8000, guard);
        for (String key : List.of("user.password", "ssn", "api_secret", "authToken", "card_number")) {
            var fail = validator.validate(Map.of(key, TextNode.valueOf("v")), Set.of(), "{\"set\":{}}");
            assertNotNull(fail, "expected rejection for " + key);
            assertEquals(RejectCode.SENSITIVE_FIELD, fail.code());
        }
        assertNull(validator.validate(Map.of("applicant.fullName", TextNode.valueOf("Asha")), Set.of(), "{}"));
    }

    @Test
    void patchValidatorRejectsFloatsAndNestedObjects() {
        SensitiveFieldGuard guard = new SensitiveFieldGuard(List.of());
        PatchValidator validator = new PatchValidator(32768, 200, 8000, guard);
        assertEquals(RejectCode.VALIDATION_FAILED,
                validator.validateKeyValue("score", DoubleNode.valueOf(1.5)).code());
        assertEquals(RejectCode.VALIDATION_FAILED,
                validator.validateKeyValue("nested", CanonicalJson.mapper().createObjectNode()).code());
    }

    @Test
    void T_INT_03_hmacDetectsTamperingWhenSha256Recomputed() {
        SnapshotIntegrity integrity = new SnapshotIntegrity("super-secret-hmac-key-32-bytes!!", "v1");
        String state = "{\"schemaVersion\":1,\"fields\":{\"applicant.fullName\":\"Asha\"}}";
        String canonical = CanonicalJson.canonicalize(state);

        Snapshot snap = new Snapshot();
        snap.setSessionId("sess-1");
        snap.setVersion(1);
        snap.setState(canonical);
        snap.setStateHash(integrity.hash(canonical));
        snap.setStateHmac(integrity.hmac(canonical, "sess-1", 1));
        snap.setHmacKeyId("v1");
        assertTrue(integrity.verify(snap));

        // Attacker alters state in DB and recomputes SHA-256 without HMAC key
        String tampered = CanonicalJson.canonicalize("{\"schemaVersion\":1,\"fields\":{\"applicant.fullName\":\"Mallory\"}}");
        snap.setState(tampered);
        snap.setStateHash(integrity.hash(tampered));
        assertFalse(integrity.verify(snap));

        // Moving valid snapshot to another session/version also fails HMAC check
        snap.setState(canonical);
        snap.setStateHash(integrity.hash(canonical));
        snap.setSessionId("sess-2");
        assertFalse(integrity.verify(snap));
    }

    @Test
    void T_SEC_3_jwtServiceRejectsForgedAndExpired() {
        JwtService svc = new JwtService("test-jwt-secret-please-change-32bytes!!", 900);
        String valid = svc.issue(42L, "asha@example.com");
        assertEquals("42", svc.parse(valid).getSubject());

        JwtService other = new JwtService("other-jwt-secret-please-change-32bytes!", 900);
        assertThrows(Exception.class, () -> other.parse(valid));

        JwtService expiredSvc = new JwtService("test-jwt-secret-please-change-32bytes!!", -10);
        String expired = expiredSvc.issue(42L, "asha@example.com");
        assertThrows(Exception.class, () -> svc.parse(expired));
    }

    @Test
    void T_SEC_4_authRateLimitFilterReturns429WithRetryAfter() throws Exception {
        AuthRateLimitFilter filter = new AuthRateLimitFilter(3);
        for (int i = 0; i < 3; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("10.0.0.99");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, new MockFilterChain());
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest blocked = new MockHttpServletRequest("POST", "/api/auth/login");
        blocked.setRemoteAddr("10.0.0.99");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        filter.doFilter(blocked, blockedRes, new MockFilterChain());
        assertEquals(429, blockedRes.getStatus());
        assertEquals("60", blockedRes.getHeader("Retry-After"));
    }

    @Test
    void uiAllowlistRejectsFieldsAndOutOfRangeStep() {
        ObjectNode ui = CanonicalJson.mapper().createObjectNode();
        ui.put("activeStep", 2);
        ui.put("activeTab", "review");
        assertNull(UiStateAllowlist.validate(ui));

        ObjectNode badStep = CanonicalJson.mapper().createObjectNode();
        badStep.put("activeStep", 99);
        assertEquals(RejectCode.UNKNOWN_UI_KEY, UiStateAllowlist.validate(badStep).code());

        ObjectNode badField = CanonicalJson.mapper().createObjectNode();
        badField.put("fields.name", "x");
        assertEquals(RejectCode.UNKNOWN_UI_KEY, UiStateAllowlist.validate(badField).code());
    }
}
