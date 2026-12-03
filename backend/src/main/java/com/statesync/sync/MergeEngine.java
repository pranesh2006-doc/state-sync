package com.statesync.sync;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * Pure merge: overlap is field keys changed by other devices since baseVersion
 * that this op also mutates, excluding identical writes.
 */
public final class MergeEngine {

    public record Result(boolean conflict, Set<String> overlap, Map<String, JsonNode> appliedSet) {}

    public Result evaluate(
            Set<String> patchKeys,
            Map<String, JsonNode> incomingValues,
            Map<String, JsonNode> currentValues,
            Set<String> serverChangedByOthers
    ) {
        Set<String> overlap = new LinkedHashSet<>();
        for (String key : patchKeys) {
            if (!serverChangedByOthers.contains(key)) {
                continue;
            }
            JsonNode incoming = incomingValues.get(key);
            JsonNode current = currentValues.get(key);
            if (jsonEquals(incoming, current)) {
                continue;
            }
            overlap.add(key);
        }
        Map<String, JsonNode> applied = new LinkedHashMap<>(incomingValues);
        return new Result(!overlap.isEmpty(), overlap, applied);
    }

    private static boolean jsonEquals(JsonNode a, JsonNode b) {
        if (a == null && b == null) {
            return true;
        }
        if (a == null || b == null) {
            return false;
        }
        return Objects.equals(a, b);
    }
}
