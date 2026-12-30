<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
const V8_PREVIOUS='bf2e9aba6704c4c2f447909e25593ada0a7dd7812bd16718e15875abf62841f6';
const V7_PREVIOUS='d4a6bedbf0e5dc42de312c1272b02d6ac9923cae10e60fe8b5e9de1dfeaef6b5';
function v7_fields(){return json_decode('{"post_revise":["title","excerpt"],"text_edit":["after"],"block_edit":["after"],"media_attach":["post_id","previous_id"],"media_edit":["alt"],"seo_edit":["title","description","focus_keyword","og_title","og_description","twitter_title","twitter_description"],"elementor_edit":["title","text","title_color","text_color","align","align_mobile","align_tablet"],"custom_css_patch":["typed_styles"],"shop_edit":["regular_price"],"editorial_update":["alt","description","image_id"]}',true,8,JSON_THROW_ON_ERROR);}
function v7_dependencies(){return json_decode('["editorial_state","media_attach","media_edit","seo_edit","seo_read","operation_status","operation_rollback"]',true,8,JSON_THROW_ON_ERROR);}
