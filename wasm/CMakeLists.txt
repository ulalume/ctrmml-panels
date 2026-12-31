cmake_minimum_required(VERSION 3.20)
project(ctrmml_panels_wasm LANGUAGES C CXX)

if(NOT CMAKE_SYSTEM_NAME STREQUAL "Emscripten")
  message(FATAL_ERROR "The wasm modules must be configured with Emscripten (use emcmake).")
endif()

# Allow third-party projects with older cmake_minimum_required.
set(CMAKE_POLICY_VERSION_MINIMUM 3.5)
if(POLICY CMP0135)
  cmake_policy(SET CMP0135 NEW)
endif()

include(FetchContent)
# Local checkouts: -DFETCHCONTENT_SOURCE_DIR_<NAME>=<dir>
FetchContent_Declare(
  ctrmml_cmd
  GIT_REPOSITORY https://github.com/ulalume/ctrmml-cmd.git
  GIT_TAG v0.0.76
)
FetchContent_Declare(
  ym2612_format
  GIT_REPOSITORY https://github.com/ulalume/ym2612_format.git
  GIT_TAG v0.5.0
)
FetchContent_Declare(
  ym2612_eg
  GIT_REPOSITORY https://github.com/ulalume/ym2612_eg.git
  GIT_TAG v0.11.0
)
set(YM2612_FORMAT_BUILD_CLI OFF CACHE BOOL "" FORCE)
set(YM2612_FORMAT_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(YM2612_EG_BUILD_TESTS OFF CACHE BOOL "" FORCE)

FetchContent_MakeAvailable(ctrmml_cmd)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
add_compile_options(-fexceptions)
FetchContent_MakeAvailable(ym2612_format ym2612_eg)

add_executable(ym2612_wasm src/exports.cpp src/eg_exports.cpp)
target_link_libraries(ym2612_wasm PRIVATE ym2612_format ym2612_eg)

set_target_properties(ym2612_wasm PROPERTIES
  OUTPUT_NAME "ym2612_format"
  SUFFIX ".js")

target_link_options(ym2612_wasm PRIVATE
  -fexceptions
  -lembind
  "SHELL:-sALLOW_MEMORY_GROWTH=1"
  "SHELL:-sEXPORTED_FUNCTIONS=_malloc,_free,_ym2612_version,_ym2612_formats_json,_ym2612_parse_json,_ym2612_convert,_ym2612_free"
  "SHELL:-sEXPORTED_RUNTIME_METHODS=UTF8ToString,stringToUTF8,lengthBytesUTF8,HEAPU8,HEAPU32"
  "SHELL:-sENVIRONMENT=web,node"
  "SHELL:-sMIN_SAFARI_VERSION=160200"
  "SHELL:-sMODULARIZE=1"
  "SHELL:-sEXPORT_NAME=createYm2612Module"
  "SHELL:-sINCOMING_MODULE_JS_API=locateFile,printErr"
  "SHELL:-sSTRICT=1")

# The artifacts, in ARTIFACT_DIR.
set(ARTIFACT_DIR "${CMAKE_BINARY_DIR}" CACHE PATH "Where the modules go")
add_custom_target(artifacts
  COMMAND ${CMAKE_COMMAND} -E copy_if_different
    $<TARGET_FILE:ctrmml-preview>
    $<TARGET_FILE:ym2612_wasm>
    $<TARGET_FILE_DIR:ym2612_wasm>/ym2612_format.wasm
    "${ARTIFACT_DIR}"
  DEPENDS ctrmml-preview ym2612_wasm
)
