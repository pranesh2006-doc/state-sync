package com.statesync;

import com.fasterxml.jackson.databind.JsonNode;
import com.statesync.repo.SnapshotRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class ConflictMatrixIT extends AbstractIT {

    @Autowired
    private SnapshotRepository snapshotRepo;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void T_CF_1_1_sameDeviceDifferentFields() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        var r = sync(tokenA, deviceA, Map.of(
                "deviceId", deviceA,
                "known", Map.of(sid, 0),
                "operations", List.of(
                        editOp(UUID.randomUUID().toString(), sid, 0, Map.of("applicant.fullName", "Asha")),
                        editOp(UUID.randomUUID().toString(), sid, 0, Map.of("statement.body", "hello"))
                )
        ));
        assertEquals("APPLIED", r.get("results").get(0).get("status").asText());
        assertEquals("MERGED", r.get("results").get(1).get("status").asText());
        assertEquals(2, r.get("sessions").get(0).get("stateVersion").asInt());
    }

    @Test
    void T_CF_1_2_sameDeviceSameFieldOrdered() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        var r = sync(tokenA, deviceA, Map.of(
                "deviceId", deviceA,
                "known", Map.of(sid, 0),
                "operations", List.of(
                        editOp(UUID.randomUUID().toString(), sid, 0, Map.of("x", "one")),
                        editOp(UUID.randomUUID().toString(), sid, 0, Map.of("x", "two"))
                )
        ));
        assertEquals("APPLIED", r.get("results").get(0).get("status").asText());
        assertEquals("MERGED", r.get("results").get(1).get("status").asText());
        assertEquals("two", r.get("sessions").get(0).get("state").get("fields").get("x").asText());
    }

    @Test
    void T_CF_1_3_fiveOpsBatch() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        var ops = List.of(
                editOp(UUID.randomUUID().toString(), sid, 0, Map.of("a", "1")),
                editOp(UUID.randomUUID().toString(), sid, 0, Map.of("b", "2")),
                editOp(UUID.randomUUID().toString(), sid, 0, Map.of("c", "3")),
                editOp(UUID.randomUUID().toString(), sid, 0, Map.of("d", "4")),
                editOp(UUID.randomUUID().toString(), sid, 0, Map.of("e", "5"))
        );
        var r = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0), "operations", ops));
        r.get("results").forEach(n -> assertTrue(List.of("APPLIED", "MERGED").contains(n.get("status").asText())));
        assertEquals(5, r.get("sessions").get(0).get("stateVersion").asInt());
    }

    @Test
    void T_CF_1_4_duplicateAfterApply() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        String op1 = UUID.randomUUID().toString();
        String op2 = UUID.randomUUID().toString();
        var body1 = Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(op1, sid, 0, Map.of("x", "a"))));
        sync(tokenA, deviceA, body1);
        var r = sync(tokenA, deviceA, Map.of(
                "deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(
                        editOp(op1, sid, 0, Map.of("x", "a")),
                        editOp(op2, sid, 0, Map.of("y", "b"))
                )
        ));
        assertEquals("DUPLICATE", r.get("results").get(0).get("status").asText());
        assertEquals("APPLIED", r.get("results").get(0).get("outcome").asText());
        assertEquals("MERGED", r.get("results").get(1).get("status").asText());
    }

    @Test
    void T_CF_2_1_differentFieldsTwoDevices() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "fromA")))));
        var r = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("Y", "fromB")))));
        assertEquals("MERGED", r.get("results").get(0).get("status").asText());
        var fields = r.get("sessions").get(0).get("state").get("fields");
        assertEquals("fromA", fields.get("X").asText());
        assertEquals("fromB", fields.get("Y").asText());
    }

    @Test
    void T_CF_2_3_partialOverlapWholeOpHeld() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "a", "Z", "keep")))));
        var r = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "b", "Y", "new")))));
        assertEquals("CONFLICT", r.get("results").get(0).get("status").asText());
        var get = http.exchange("/api/sessions/" + sid, HttpMethod.GET, new HttpEntity<>(headers(tokenA, deviceA)), Map.class);
        assertEquals(1, ((Map<?, ?>) ((Map<?, ?>) get.getBody()).get("state")).get("schemaVersion") != null
                ? ((Map<?, ?>) get.getBody()).get("stateVersion") : ((Number) get.getBody().get("stateVersion")).intValue());
    }

    @Test
    void T_CF_3_1_sameFieldTwoDevicesConflict() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "A")))));
        var r = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "B")))));
        assertEquals("CONFLICT", r.get("results").get(0).get("status").asText());
        assertNotNull(r.get("results").get(0).get("conflictId"));
    }

    @Test
    void T_CF_3_2_sameValueNoConflict() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "same")))));
        var r = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "same")))));
        assertEquals("MERGED", r.get("results").get(0).get("status").asText());
    }

    @Test
    void T_CF_3_4_concurrentArrival() throws Exception {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(2);
        AtomicReference<String> s1 = new AtomicReference<>();
        AtomicReference<String> s2 = new AtomicReference<>();
        Thread t1 = new Thread(() -> {
            await(start);
            var r = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                    "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "A")))));
            s1.set(r.get("results").get(0).get("status").asText());
            done.countDown();
        });
        Thread t2 = new Thread(() -> {
            await(start);
            var r = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                    "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "B")))));
            s2.set(r.get("results").get(0).get("status").asText());
            done.countDown();
        });
        t1.start();
        t2.start();
        start.countDown();
        done.await();
        var statuses = List.of(s1.get(), s2.get());
        assertTrue(statuses.contains("APPLIED"));
        assertTrue(statuses.contains("CONFLICT"));
        assertEquals(1, statuses.stream().filter("APPLIED"::equals).count());
    }

    @Test
    void T_CF_4_5_baseAheadRejected() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        var r = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 9, Map.of("X", "nope")))));
        assertEquals("REJECTED", r.get("results").get(0).get("status").asText());
        assertEquals("BASE_VERSION_AHEAD", r.get("results").get(0).get("rejectCode").asText());
    }

    @Test
    void T_LC_5_operationIdReuse() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        String op = UUID.randomUUID().toString();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(op, sid, 0, Map.of("X", "one")))));
        var r = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 1),
                "operations", List.of(editOp(op, sid, 0, Map.of("X", "two")))));
        assertEquals("REJECTED", r.get("results").get(0).get("status").asText());
        assertEquals("OPERATION_ID_REUSE", r.get("results").get(0).get("rejectCode").asText());
    }

    @Test
    void T_LC_6_rejectedReplay() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        String op = UUID.randomUUID().toString();
        var first = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(op, sid, 0, Map.of("password", "secret")))));
        assertEquals("REJECTED", first.get("results").get(0).get("status").asText());
        var second = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(op, sid, 0, Map.of("password", "secret")))));
        assertEquals("DUPLICATE", second.get("results").get(0).get("status").asText());
        assertEquals("REJECTED", second.get("results").get(0).get("outcome").asText());
    }

    @Test
    void T_UI_02_fieldsInUiRejected() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        var r = sync(tokenA, deviceA, Map.of(
                "deviceId", deviceA,
                "known", Map.of(sid, 0),
                "operations", List.of(Map.of("kind", "UI", "sessionId", sid, "ui", Map.of("fields", Map.of("x", 1))))
        ));
        assertEquals("REJECTED", r.get("results").get(0).get("status").asText());
        assertEquals("UNKNOWN_UI_KEY", r.get("results").get(0).get("rejectCode").asText());
    }

    @Test
    void T_UI_03_uiDoesNotBumpVersion() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        var r = sync(tokenA, deviceA, Map.of(
                "deviceId", deviceA,
                "known", Map.of(sid, 0),
                "operations", List.of(Map.of("kind", "UI", "sessionId", sid, "ui", Map.of("activeStep", 2)))
        ));
        assertEquals(1, r.get("uiResults").size());
        var get = http.exchange("/api/sessions/" + sid, HttpMethod.GET, new HttpEntity<>(headers(tokenA, deviceA)), Map.class);
        assertEquals(0, ((Number) get.getBody().get("stateVersion")).intValue());
    }

    @Test
    void T_SEC_1_idor() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        String otherEmail = "o" + UUID.randomUUID() + "@ex.com";
        var other = http.postForEntity("/api/auth/register", Map.of(
                "email", otherEmail, "password", password, "displayName", "Other",
                "deviceId", UUID.randomUUID().toString(), "deviceLabel", "x"
        ), Map.class);
        String otherToken = (String) other.getBody().get("accessToken");
        var res = http.exchange("/api/sessions/" + sid, HttpMethod.GET,
                new HttpEntity<>(headers(otherToken, UUID.randomUUID().toString())), String.class);
        assertEquals(HttpStatus.NOT_FOUND, res.getStatusCode());
    }

    @Test
    void T_CF_5_1_resolveIdempotent() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "A")))));
        var conflict = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "B")))));
        String cid = conflict.get("results").get(0).get("conflictId").asText();
        String op = UUID.randomUUID().toString();
        Map<String, Object> body = Map.of(
                "operationId", op,
                "expectedServerVersion", 1,
                "resolutions", Map.of("X", Map.of("choice", "LOCAL"))
        );
        var r1 = http.exchange("/api/conflicts/" + cid + "/resolve", HttpMethod.POST,
                new HttpEntity<>(body, headers(tokenB, deviceB)), Map.class);
        var r2 = http.exchange("/api/conflicts/" + cid + "/resolve", HttpMethod.POST,
                new HttpEntity<>(body, headers(tokenB, deviceB)), Map.class);
        assertEquals(HttpStatus.OK, r1.getStatusCode());
        assertEquals(r1.getBody().get("appliedVersion"), r2.getBody().get("appliedVersion"));
    }

    @Test
    void T_CF_4_4_archivedThenResubmit() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        http.exchange("/api/sessions/" + sid, HttpMethod.PATCH,
                new HttpEntity<>(Map.of("status", "ARCHIVED"), headers(tokenA, deviceA)), Map.class);
        String oldOp = UUID.randomUUID().toString();
        var rejected = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(oldOp, sid, 0, Map.of("X", "v")))));
        assertEquals("SESSION_ARCHIVED", rejected.get("results").get(0).get("rejectCode").asText());
        http.exchange("/api/sessions/" + sid, HttpMethod.PATCH,
                new HttpEntity<>(Map.of("status", "ACTIVE"), headers(tokenA, deviceA)), Map.class);
        String newOp = UUID.randomUUID().toString();
        var applied = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(Map.of(
                        "operationId", newOp, "kind", "EDIT", "sessionId", sid, "baseVersion", 0,
                        "payload", Map.of("set", Map.of("X", "v"), "unset", List.of()),
                        "supersedes", oldOp
                ))));
        assertEquals("APPLIED", applied.get("results").get(0).get("status").asText());
        var replay = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 1),
                "operations", List.of(editOp(oldOp, sid, 0, Map.of("X", "v")))));
        assertEquals("DUPLICATE", replay.get("results").get(0).get("status").asText());
        assertEquals("REJECTED", replay.get("results").get(0).get("outcome").asText());
    }

    @Test
    void T_CF_2_2_mergedClientReceivesFullMergedState() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "fromA")))));
        var r = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("Y", "fromB")))));
        assertEquals("MERGED", r.get("results").get(0).get("status").asText());
        assertEquals(2, r.get("results").get(0).get("appliedVersion").asInt());
        var fields = r.get("results").get(0).get("state").get("fields");
        assertEquals("fromA", fields.get("X").asText());
        assertEquals("fromB", fields.get("Y").asText());
        assertEquals(2, r.get("sessions").get(0).get("stateVersion").asInt());
    }

    @Test
    void T_CF_3_3_reversedArrivalOrderFlipsConflict() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        var first = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "B")))));
        var second = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "A")))));
        assertEquals("APPLIED", first.get("results").get(0).get("status").asText());
        assertEquals("CONFLICT", second.get("results").get(0).get("status").asText());
    }

    @Test
    void T_CF_4_1_and_4_2_and_4_3_delayedOps() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        String opAtV0 = UUID.randomUUID().toString();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(opAtV0, sid, 0, Map.of("X", "v1")))));
        for (int i = 2; i <= 10; i++) {
            String val = i == 5 ? "v5" : i == 9 ? "v9" : "other" + i;
            String key = (i == 5 || i == 9) ? "X" : "step" + i;
            sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, i - 1),
                    "operations", List.of(editOp(UUID.randomUUID().toString(), sid, i - 1, Map.of(key, val)))));
        }
        // T_CF_4_1: delayed op from device B (baseVersion=1 where X="v1") touching X -> CONFLICT with base="v1", server="v9"
        var conflictRes = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 1),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 1, Map.of("X", "delayedB")))));
        assertEquals("CONFLICT", conflictRes.get("results").get(0).get("status").asText());
        var openConflicts = http.exchange("/api/conflicts?status=OPEN", HttpMethod.GET,
                new HttpEntity<>(headers(tokenB, deviceB)), JsonNode.class).getBody();
        JsonNode triple = openConflicts.get(0).get("fields").get("X");
        assertEquals("v1", triple.get("base").asText());
        assertEquals("delayedB", triple.get("local").asText());
        assertEquals("v9", triple.get("server").asText());

        // T_CF_4_2: delayed op touching untouched field -> MERGED
        var mergeRes = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 1),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 1, Map.of("untouched", "ok")))));
        assertEquals("MERGED", mergeRes.get("results").get(0).get("status").asText());

        // T_CF_4_3: delayed duplicate of opAtV0 -> DUPLICATE, version remains 11
        var dupRes = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 11),
                "operations", List.of(editOp(opAtV0, sid, 0, Map.of("X", "v1")))));
        assertEquals("DUPLICATE", dupRes.get("results").get(0).get("status").asText());
        assertEquals("APPLIED", dupRes.get("results").get(0).get("outcome").asText());
        assertEquals(1, dupRes.get("results").get(0).get("appliedVersion").asInt());
    }

    @Test
    void T_CF_5_2_concurrentResolutionsOneWins() throws Exception {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "A")))));
        var conflict = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "B")))));
        String cid = conflict.get("results").get(0).get("conflictId").asText();

        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(2);
        AtomicReference<Integer> code1 = new AtomicReference<>();
        AtomicReference<Integer> code2 = new AtomicReference<>();
        AtomicReference<JsonNode> body1 = new AtomicReference<>();
        AtomicReference<JsonNode> body2 = new AtomicReference<>();

        Thread t1 = new Thread(() -> {
            await(start);
            var res = http.exchange("/api/conflicts/" + cid + "/resolve", HttpMethod.POST,
                    new HttpEntity<>(Map.of("operationId", UUID.randomUUID().toString(), "expectedServerVersion", 1,
                            "resolutions", Map.of("X", Map.of("choice", "LOCAL"))), headers(tokenB, deviceB)), JsonNode.class);
            code1.set(res.getStatusCode().value());
            body1.set(res.getBody());
            done.countDown();
        });
        Thread t2 = new Thread(() -> {
            await(start);
            var res = http.exchange("/api/conflicts/" + cid + "/resolve", HttpMethod.POST,
                    new HttpEntity<>(Map.of("operationId", UUID.randomUUID().toString(), "expectedServerVersion", 1,
                            "resolutions", Map.of("X", Map.of("choice", "SERVER"))), headers(tokenA, deviceA)), JsonNode.class);
            code2.set(res.getStatusCode().value());
            body2.set(res.getBody());
            done.countDown();
        });
        t1.start();
        t2.start();
        start.countDown();
        done.await();

        var codes = List.of(code1.get(), code2.get());
        assertTrue(codes.contains(200));
        assertTrue(codes.contains(409));
        JsonNode loserBody = code1.get() == 409 ? body1.get() : body2.get();
        assertEquals("CONFLICT_ALREADY_RESOLVED", loserBody.get("code").asText());
        assertNotNull(loserBody.get("resolution"));
    }

    @Test
    void T_CF_5_3_and_5_4_and_5_5_and_5_6_resolutionEdgeCases() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "A1", "U", "u1")))));
        var conflict = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "B1")))));
        String cid = conflict.get("results").get(0).get("conflictId").asText();

        // T_CF_5_6: further same-device edit to conflicting field creates second conflict, no corruption
        var secondCf = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 1),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "B2")))));
        assertEquals("CONFLICT", secondCf.get("results").get(0).get("status").asText());

        // T_CF_5_5: incomplete resolution -> 422
        var incomplete = http.exchange("/api/conflicts/" + cid + "/resolve", HttpMethod.POST,
                new HttpEntity<>(Map.of("operationId", UUID.randomUUID().toString(), "expectedServerVersion", 1,
                        "resolutions", Map.of()), headers(tokenB, deviceB)), JsonNode.class);
        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, incomplete.getStatusCode());

        // T_CF_5_4: edit unrelated field U -> resolution still applies on top
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 1),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 1, Map.of("U", "u2")))));
        // Now edit conflicting field X -> T_CF_5_3 STALE_RESOLUTION refreshes conflict preserving base & local
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 2),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 2, Map.of("X", "A2")))));
        var staleRes = http.exchange("/api/conflicts/" + cid + "/resolve", HttpMethod.POST,
                new HttpEntity<>(Map.of("operationId", UUID.randomUUID().toString(), "expectedServerVersion", 1,
                        "resolutions", Map.of("X", Map.of("choice", "LOCAL"))), headers(tokenB, deviceB)), JsonNode.class);
        assertEquals(HttpStatus.CONFLICT, staleRes.getStatusCode());
        assertEquals("STALE_RESOLUTION", staleRes.getBody().get("code").asText());
        JsonNode refreshedTriple = staleRes.getBody().get("conflict").get("fields").get("X");
        assertEquals("B1", refreshedTriple.get("local").asText());
        assertEquals("A2", refreshedTriple.get("server").asText());

        // Re-resolution after refresh succeeds
        var okRes = http.exchange("/api/conflicts/" + cid + "/resolve", HttpMethod.POST,
                new HttpEntity<>(Map.of("operationId", UUID.randomUUID().toString(), "expectedServerVersion", 3,
                        "resolutions", Map.of("X", Map.of("choice", "CUSTOM", "value", "MergedX"))), headers(tokenB, deviceB)), JsonNode.class);
        assertEquals(HttpStatus.OK, okRes.getStatusCode());
        assertEquals("MergedX", okRes.getBody().get("state").get("fields").get("X").asText());
        assertEquals("u2", okRes.getBody().get("state").get("fields").get("U").asText());
    }

    @Test
    void T_UI_01_and_04_uiOrderingAndConflictIsolation() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "A")))));
        sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "B")))));

        // T_UI_01: Device A sends future timestamp, Device B arrives later with older timestamp -> B wins by ui_seq
        var r1 = sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 1),
                "operations", List.of(Map.of("kind", "UI", "sessionId", sid,
                        "clientTimestamp", Instant.now().plusSeconds(3600).toString(),
                        "ui", Map.of("activeStep", 1, "activeTab", "statement")))));
        var r2 = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 1),
                "operations", List.of(Map.of("kind", "UI", "sessionId", sid,
                        "clientTimestamp", Instant.now().minusSeconds(3600).toString(),
                        "ui", Map.of("activeStep", 2, "activeTab", "review")))));
        assertTrue(r2.get("uiResults").get(0).get("uiSeq").asLong() > r1.get("uiResults").get(0).get("uiSeq").asLong());
        var get = http.exchange("/api/sessions/" + sid, HttpMethod.GET, new HttpEntity<>(headers(tokenA, deviceA)), JsonNode.class).getBody();
        assertEquals(2, get.get("uiState").get("activeStep").asInt());
        assertEquals("review", get.get("uiState").get("activeTab").asText());

        // T_UI_04: open conflict remains intact
        var openConflicts = http.exchange("/api/conflicts?status=OPEN", HttpMethod.GET,
                new HttpEntity<>(headers(tokenA, deviceA)), JsonNode.class).getBody();
        assertEquals(1, openConflicts.size());
    }

    @Test
    void T_INT_02_corruptLatestSnapshotFallsBackAndFlagsWarning() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "good1")))));
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 1),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 1, Map.of("X", "corrupt2")))));

        jdbc.update("UPDATE snapshots SET state = ? WHERE session_id = ? AND version = 2",
                "{\"schemaVersion\":1,\"fields\":{\"X\":\"tampered\"}}", sid);

        var latest = http.exchange("/api/sessions/" + sid + "/snapshots/latest", HttpMethod.GET,
                new HttpEntity<>(headers(tokenA, deviceA)), JsonNode.class).getBody();
        assertTrue(latest.get("integrityWarning").asBoolean());
        assertEquals(1, latest.get("version").asInt());
        assertEquals("good1", latest.get("state").get("fields").get("X").asText());
    }

    @Test
    void T_SEC_1_and_3_idorMatrixAndInvalidJwt() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "A")))));
        var cf = sync(tokenB, deviceB, Map.of("deviceId", deviceB, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "B")))));
        String cid = cf.get("results").get(0).get("conflictId").asText();

        String otherEmail = "o" + UUID.randomUUID() + "@ex.com";
        String otherDev = UUID.randomUUID().toString();
        var other = http.postForEntity("/api/auth/register", Map.of(
                "email", otherEmail, "password", password, "displayName", "Other",
                "deviceId", otherDev, "deviceLabel", "x"
        ), JsonNode.class);
        String otherToken = other.getBody().get("accessToken").asText();

        assertEquals(HttpStatus.NOT_FOUND, http.exchange("/api/sessions/" + sid, HttpMethod.GET,
                new HttpEntity<>(headers(otherToken, otherDev)), String.class).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, http.exchange("/api/sessions/" + sid, HttpMethod.PATCH,
                new HttpEntity<>(Map.of("name", "hijack"), headers(otherToken, otherDev)), String.class).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, http.exchange("/api/sessions/" + sid + "/snapshots", HttpMethod.GET,
                new HttpEntity<>(headers(otherToken, otherDev)), String.class).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, http.exchange("/api/sessions/" + sid + "/snapshots/latest", HttpMethod.GET,
                new HttpEntity<>(headers(otherToken, otherDev)), String.class).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, http.exchange("/api/sessions/" + sid + "/restore", HttpMethod.POST,
                new HttpEntity<>(Map.of("operationId", UUID.randomUUID().toString(), "version", 1, "expectedVersion", 1),
                        headers(otherToken, otherDev)), String.class).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, http.exchange("/api/conflicts/" + cid + "/resolve", HttpMethod.POST,
                new HttpEntity<>(Map.of("operationId", UUID.randomUUID().toString(), "expectedServerVersion", 1,
                        "resolutions", Map.of("X", Map.of("choice", "LOCAL"))), headers(otherToken, otherDev)), String.class).getStatusCode());

        // Foreign session in /sync -> REJECTED SESSION_NOT_FOUND (no IDOR oracle)
        var syncIdor = sync(otherToken, otherDev, Map.of("deviceId", otherDev, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "hijack")))));
        assertEquals("REJECTED", syncIdor.get("results").get(0).get("status").asText());
        assertEquals("SESSION_NOT_FOUND", syncIdor.get("results").get(0).get("rejectCode").asText());

        // T_SEC_3: forged JWT -> 401
        assertEquals(HttpStatus.UNAUTHORIZED, http.exchange("/api/sessions", HttpMethod.GET,
                new HttpEntity<>(headers("forged.jwt.token", deviceA)), String.class).getStatusCode());
    }

    @Test
    void restoreCreatesNewVersionAndIsIdempotent() {
        var session = createSession(tokenA, deviceA);
        String sid = session.get("id").asText();
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 0),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 0, Map.of("X", "v1")))));
        sync(tokenA, deviceA, Map.of("deviceId", deviceA, "known", Map.of(sid, 1),
                "operations", List.of(editOp(UUID.randomUUID().toString(), sid, 1, Map.of("X", "v2")))));

        String restoreOp = UUID.randomUUID().toString();
        var body = Map.of("operationId", restoreOp, "version", 1, "expectedVersion", 2);
        var r1 = http.exchange("/api/sessions/" + sid + "/restore", HttpMethod.POST,
                new HttpEntity<>(body, headers(tokenA, deviceA)), JsonNode.class);
        var r2 = http.exchange("/api/sessions/" + sid + "/restore", HttpMethod.POST,
                new HttpEntity<>(body, headers(tokenA, deviceA)), JsonNode.class);
        assertEquals(HttpStatus.OK, r1.getStatusCode());
        assertEquals(3, r1.getBody().get("appliedVersion").asInt());
        assertEquals("v1", r1.getBody().get("state").get("fields").get("X").asText());
        assertEquals(3, r2.getBody().get("appliedVersion").asInt());
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
