package com.dongchen.advisor.mobile;

import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.StandardCopyOption;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Single writer. An atomic link swap keeps the previous bundle live until commit. */
final class OtaStore {
    private static final int MAX_DOWNLOAD = 40 * 1024 * 1024;
    private final File root;
    final File live;

    OtaStore(File root) {
        this.root = root;
        live = new File(root, "ota_www");
    }

    interface Progress { void report(String stage, int percent); }

    void install(URL url, String version, String token, Progress progress) throws IOException {
        File zip = new File(root, "ota.zip");
        File staging = new File(root, "ota_www_staging");
        try {
            progress.report("downloading", 0);
            download(url, token, zip, progress);
            progress.report("installing", 85);
            clear(staging);
            Files.createDirectory(staging.toPath());
            extract(zip, staging);
            File bundle = new File(staging, "index.html").isFile() ? staging : new File(staging, "dist");
            if (!new File(bundle, "index.html").isFile()) throw new IOException("更新包缺少 index.html");
            File slot = new File(root, "ota_a");
            if (Files.isSymbolicLink(live.toPath()) && Files.readSymbolicLink(live.toPath()).equals(slot.toPath().getFileName())) slot = new File(root, "ota_b");
            clear(slot);
            Files.move(bundle.toPath(), slot.toPath(), StandardCopyOption.ATOMIC_MOVE);
            try (Writer out = new FileWriter(new File(slot, ".bundle_version"))) {
                out.write(version);
            }
            File next = new File(root, "ota_next");
            Files.deleteIfExists(next.toPath());
            Files.createSymbolicLink(next.toPath(), slot.toPath().getFileName());
            Files.move(next.toPath(), live.toPath(), StandardCopyOption.ATOMIC_MOVE,
                    StandardCopyOption.REPLACE_EXISTING);
        } finally {
            zip.delete();
            if (staging.exists()) staging.delete();
        }
    }

    void reset() throws IOException {
        clear(live);
        for (String name : new String[]{"ota_a", "ota_b", "ota_www_staging", "ota_next"}) {
            clear(new File(root, name));
        }
    }

    private static void clear(File file) throws IOException {
        if (Files.isDirectory(file.toPath(), LinkOption.NOFOLLOW_LINKS)) {
            File[] children = file.listFiles();
            if (children == null) throw new IOException("无法读取更新目录");
            for (File child : children) clear(child);
        }
        Files.deleteIfExists(file.toPath());
    }

    private static void download(URL url, String token, File zip, Progress progress) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setConnectTimeout(30000);
        conn.setReadTimeout(30000);
        conn.setInstanceFollowRedirects(false);
        if (token != null && !token.isEmpty()) conn.setRequestProperty("Authorization", "Bearer " + token);
        try {
            int status = conn.getResponseCode();
            if (status != 200) throw new IOException("下载失败 (HTTP " + status + ")");
            long size = conn.getContentLengthLong();
            if (size > MAX_DOWNLOAD) throw new IOException("更新包超过 40 MiB");
            try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(zip)) {
                byte[] buffer = new byte[32768];
                int total = 0, last = 0;
                for (int n; (n = in.read(buffer)) != -1;) {
                    total += n;
                    if (total > MAX_DOWNLOAD) throw new IOException("更新包超过 40 MiB");
                    out.write(buffer, 0, n);
                    int percent = (int) (80L * total / (size > 0 ? size : MAX_DOWNLOAD));
                    if (percent > last) progress.report("downloading", last = percent);
                }
                if (size >= 0 && total != size) throw new IOException("下载不完整");
            }
        } finally {
            conn.disconnect();
        }
    }

    private static void extract(File zip, File staging) throws IOException {
        String canonicalStaging = staging.getCanonicalPath();
        try (ZipInputStream in = new ZipInputStream(new BufferedInputStream(new FileInputStream(zip)))) {
            int count = 0, total = 0;
            byte[] buffer = new byte[32768];
            for (ZipEntry entry; (entry = in.getNextEntry()) != null;) {
                String name = entry.getName();
                File target = new File(staging, name);
                String canonicalDest = target.getCanonicalPath();
                if (++count > 5000 || name.startsWith("/") || name.contains("\\")
                        || name.split("/").length > 48 || !canonicalDest.startsWith(canonicalStaging + File.separator)) {
                    throw new IOException("无效的更新包路径");
                }
                if (entry.isDirectory()) {
                    if (in.read() != -1) throw new IOException("无效目录");
                    continue;
                }
                Files.createDirectories(target.getParentFile().toPath());
                if (!target.createNewFile()) throw new IOException("重复文件");
                try (OutputStream out = new FileOutputStream(target)) {
                    for (int n; (n = in.read(buffer)) != -1;) {
                        total += n;
                        if (total > 160 * 1024 * 1024) throw new IOException("解压内容过大");
                        out.write(buffer, 0, n);
                    }
                }
            }
        }
    }
}
