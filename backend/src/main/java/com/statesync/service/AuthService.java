package com.statesync.service;

import com.statesync.domain.Device;
import com.statesync.domain.RefreshToken;
import com.statesync.domain.User;
import com.statesync.dto.auth.AuthDtos;
import com.statesync.repo.DeviceRepository;
import com.statesync.repo.RefreshTokenRepository;
import com.statesync.repo.UserRepository;
import com.statesync.security.JwtService;
import com.statesync.web.ApiException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.UUID;

@Service
public class AuthService {
    public static final String REFRESH_COOKIE = "ss_refresh";

    private final UserRepository users;
    private final DeviceRepository devices;
    private final RefreshTokenRepository refreshTokens;
    private final PasswordEncoder encoder;
    private final JwtService jwtService;
    private final long refreshTtlDays;

    public AuthService(
            UserRepository users,
            DeviceRepository devices,
            RefreshTokenRepository refreshTokens,
            PasswordEncoder encoder,
            JwtService jwtService,
            @Value("${jwt.refresh-ttl-days}") long refreshTtlDays
    ) {
        this.users = users;
        this.devices = devices;
        this.refreshTokens = refreshTokens;
        this.encoder = encoder;
        this.jwtService = jwtService;
        this.refreshTtlDays = refreshTtlDays;
    }

    @Transactional
    public AuthDtos.AuthResponse register(AuthDtos.RegisterRequest req, String userAgent, HttpServletResponse res) {
        if (users.existsByEmail(req.email().toLowerCase())) {
            throw new ApiException(HttpStatus.CONFLICT, "EMAIL_TAKEN", "Email already registered");
        }
        User user = new User();
        user.setEmail(req.email().toLowerCase());
        user.setPasswordHash(encoder.encode(req.password()));
        user.setDisplayName(req.displayName());
        users.save(user);
        return issue(user, req.deviceId(), req.deviceLabel(), userAgent, res);
    }

    @Transactional
    public AuthDtos.AuthResponse login(AuthDtos.LoginRequest req, String userAgent, HttpServletResponse res) {
        User user = users.findByEmail(req.email().toLowerCase())
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "BAD_CREDENTIALS", "Invalid credentials"));
        if (!encoder.matches(req.password(), user.getPasswordHash())) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "BAD_CREDENTIALS", "Invalid credentials");
        }
        return issue(user, req.deviceId(), req.deviceLabel(), userAgent, res);
    }

    @Transactional
    public AuthDtos.AuthResponse refresh(HttpServletRequest request, HttpServletResponse res) {
        String raw = cookie(request, REFRESH_COOKIE);
        if (raw == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "NO_REFRESH", "Refresh cookie missing");
        }
        RefreshToken token = refreshTokens.findByTokenHash(hash(raw))
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_REFRESH", "Invalid refresh"));
        if (token.getRevokedAt() != null || token.getExpiresAt().isBefore(Instant.now())) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_REFRESH", "Invalid refresh");
        }
        token.setRevokedAt(Instant.now());
        refreshTokens.save(token);
        Device device = token.getDevice();
        String deviceUuid = device == null ? UUID.randomUUID().toString() : device.getDeviceUuid();
        return issue(token.getUser(), deviceUuid, device == null ? "browser" : device.getLabel(), null, res);
    }

    @Transactional
    public void logout(HttpServletRequest request, HttpServletResponse res) {
        String raw = cookie(request, REFRESH_COOKIE);
        if (raw != null) {
            refreshTokens.findByTokenHash(hash(raw)).ifPresent(t -> {
                t.setRevokedAt(Instant.now());
                refreshTokens.save(t);
            });
        }
        Cookie cookie = new Cookie(REFRESH_COOKIE, "");
        cookie.setHttpOnly(true);
        cookie.setPath("/api/auth");
        cookie.setMaxAge(0);
        res.addCookie(cookie);
    }

    private AuthDtos.AuthResponse issue(User user, String deviceUuid, String label, String userAgent, HttpServletResponse res) {
        if (deviceUuid == null || deviceUuid.isBlank()) {
            deviceUuid = UUID.randomUUID().toString();
        }
        String finalUuid = deviceUuid;
        Device device = devices.findByUserIdAndDeviceUuid(user.getId(), finalUuid).orElseGet(() -> {
            Device d = new Device();
            d.setUser(user);
            d.setDeviceUuid(finalUuid);
            d.setLabel(label == null || label.isBlank() ? "browser" : label);
            d.setUserAgent(userAgent);
            return devices.save(d);
        });
        if (device.getRevokedAt() != null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "DEVICE_REVOKED", "Device revoked");
        }
        device.setLastSeenAt(Instant.now());
        if (userAgent != null) {
            device.setUserAgent(userAgent);
        }
        devices.save(device);

        String refreshRaw = UUID.randomUUID().toString() + UUID.randomUUID();
        RefreshToken rt = new RefreshToken();
        rt.setUser(user);
        rt.setDevice(device);
        rt.setTokenHash(hash(refreshRaw));
        rt.setExpiresAt(Instant.now().plus(refreshTtlDays, ChronoUnit.DAYS));
        refreshTokens.save(rt);

        Cookie cookie = new Cookie(REFRESH_COOKIE, refreshRaw);
        cookie.setHttpOnly(true);
        cookie.setPath("/api/auth");
        cookie.setMaxAge((int) ChronoUnit.SECONDS.between(Instant.now(), rt.getExpiresAt()));
        res.addCookie(cookie);

        String access = jwtService.issue(user.getId(), user.getEmail());
        return new AuthDtos.AuthResponse(access, new AuthDtos.UserView(user.getId(), user.getEmail(), user.getDisplayName()), device.getDeviceUuid());
    }

    private static String cookie(HttpServletRequest request, String name) {
        if (request.getCookies() == null) {
            return null;
        }
        for (Cookie c : request.getCookies()) {
            if (name.equals(c.getName())) {
                return c.getValue();
            }
        }
        return null;
    }

    public static String hash(String raw) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
