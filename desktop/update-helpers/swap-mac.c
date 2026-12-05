// Exchange two complete bundles on the same volume. At every instant, including
// after an interrupted update, Finder can still open the target application.
#include <stdio.h>

int main(int argc, char **argv) {
    if (argc != 3) return 2;
    if (renamex_np(argv[1], argv[2], RENAME_SWAP) != 0) {
        perror("Could not exchange app bundles");
        return 1;
    }
    return 0;
}
