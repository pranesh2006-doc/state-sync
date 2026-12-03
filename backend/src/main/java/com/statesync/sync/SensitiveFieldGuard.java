package com.statesync.sync;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.regex.Pattern;

@Component
public class SensitiveFieldGuard {
    private final List<Pattern> patterns;

    @Autowired
    public SensitiveFieldGuard(Environment env) {
        this(Binder.get(env)
                .bind("statesync.sensitive-key-patterns", Bindable.listOf(String.class))
                .orElse(List.of()));
    }

    public SensitiveFieldGuard(List<String> patterns) {
        this.patterns = patterns.stream().map(Pattern::compile).toList();
    }

    public boolean isSensitive(String key) {
        return patterns.stream().anyMatch(p -> p.matcher(key).matches());
    }
}
