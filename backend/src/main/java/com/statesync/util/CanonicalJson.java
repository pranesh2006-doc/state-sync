package com.statesync.util;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.Map;
import java.util.TreeMap;

/**
 * Canonical JSON: sorted object keys, UTF-8, no whitespace, integers only (no floats).
 */
public final class CanonicalJson {
    private static final ObjectMapper MAPPER = new ObjectMapper()
            .configure(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS, true);

    private CanonicalJson() {}

    public static String canonicalize(JsonNode node) {
        return write(sort(node));
    }

    public static String canonicalize(String json) {
        try {
            return canonicalize(MAPPER.readTree(json));
        } catch (Exception e) {
            throw new IllegalArgumentException("invalid json", e);
        }
    }

    public static String sha256Hex(String canonical) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(canonical.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    public static String sha256OfJson(JsonNode node) {
        return sha256Hex(canonicalize(node));
    }

    public static String sha256OfJson(String json) {
        return sha256Hex(canonicalize(json));
    }

    public static ObjectMapper mapper() {
        return MAPPER;
    }

    private static JsonNode sort(JsonNode node) {
        if (node == null || node.isNull()) {
            return MAPPER.getNodeFactory().nullNode();
        }
        if (node.isObject()) {
            TreeMap<String, JsonNode> sorted = new TreeMap<>();
            Iterator<Map.Entry<String, JsonNode>> it = node.fields();
            while (it.hasNext()) {
                Map.Entry<String, JsonNode> e = it.next();
                sorted.put(e.getKey(), sort(e.getValue()));
            }
            ObjectNode obj = MAPPER.createObjectNode();
            sorted.forEach(obj::set);
            return obj;
        }
        if (node.isArray()) {
            ArrayNode arr = MAPPER.createArrayNode();
            node.forEach(child -> arr.add(sort(child)));
            return arr;
        }
        if (node.isFloatingPointNumber()) {
            throw new IllegalArgumentException("floats are not allowed");
        }
        return node;
    }

    private static String write(JsonNode node) {
        try {
            return MAPPER.writeValueAsString(node);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
