package com.statesync;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.*;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers
public abstract class AbstractIT {
    @Container
    static MySQLContainer<?> mysql = new MySQLContainer<>("mysql:8.4")
            .withDatabaseName("statesync")
            .withUsername("statesync")
            .withPassword("statesync");

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("spring.datasource.url", mysql::getJdbcUrl);
        r.add("spring.datasource.username", mysql::getUsername);
        r.add("spring.datasource.password", mysql::getPassword);
        r.add("jwt.secret", () -> "test-jwt-secret-please-change-32bytes!!");
    }

    @Autowired
    protected TestRestTemplate http;

    @Autowired
    protected ObjectMapper mapper;

    protected String email;
    protected String password = "password12";
    protected String deviceA;
    protected String deviceB;
    protected String tokenA;
    protected String tokenB;

    @BeforeEach
    void registerUser() {
        email = "u" + UUID.randomUUID() + "@ex.com";
        deviceA = UUID.randomUUID().toString();
        deviceB = UUID.randomUUID().toString();
        tokenA = register(deviceA, "Laptop");
        tokenB = login(deviceB, "Phone");
    }

    protected String register(String device, String label) {
        var res = http.postForEntity("/api/auth/register", Map.of(
                "email", email, "password", password, "displayName", "Tester",
                "deviceId", device, "deviceLabel", label
        ), JsonNode.class);
        return res.getBody().get("accessToken").asText();
    }

    protected String login(String device, String label) {
        var res = http.postForEntity("/api/auth/login", Map.of(
                "email", email, "password", password, "deviceId", device, "deviceLabel", label
        ), JsonNode.class);
        return res.getBody().get("accessToken").asText();
    }

    protected HttpHeaders headers(String token, String device) {
        HttpHeaders h = new HttpHeaders();
        h.setBearerAuth(token);
        h.set("X-Client-Protocol", "1");
        h.set("X-Device-Id", device);
        h.setContentType(MediaType.APPLICATION_JSON);
        return h;
    }

    protected JsonNode createSession(String token, String device) {
        var res = http.exchange("/api/sessions", HttpMethod.POST,
                new HttpEntity<>(Map.of("name", "Grant"), headers(token, device)), JsonNode.class);
        return res.getBody();
    }

    protected JsonNode sync(String token, String device, Map<String, Object> body) {
        var res = http.exchange("/api/sync", HttpMethod.POST,
                new HttpEntity<>(body, headers(token, device)), JsonNode.class);
        return res.getBody();
    }

    protected Map<String, Object> editOp(String opId, String sessionId, int base, Map<String, Object> set) {
        return Map.of(
                "operationId", opId,
                "kind", "EDIT",
                "sessionId", sessionId,
                "baseVersion", base,
                "clientTimestamp", java.time.Instant.now().toString(),
                "payload", Map.of("set", set, "unset", List.of())
        );
    }
}
